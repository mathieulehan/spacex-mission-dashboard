# Watchdog de fraîcheur SpaceX — `spacex_freshness_check.py`

Watchdog déterministe des endpoints publics du dashboard, exécuté par un cron
Hermes durable `--no-agent` (cadence `every 15m`, `--deliver local`).
**Silencieux quand tout est sain** (stdout vide, exit 0). En anomalie, ouvre
UNE tâche Kanban dédupliquée sur le board `spacex` (assignée `researcher`) et
émet une ligne `WATCHDOG-ANOMALY ...` sur stdout (visible dans
`hermes cron runs`, aucun message de chat).

Spec d'origine : tâche `t_a8a085da` (commentaires #71/#72, fichier
`spec-watchdog-fraicheur.md` joint à cette tâche). Implémentation : `t_7503271d`.

## Endpoints surveillés et seuils

Poll séquentiel : `/api/health` → `/api/events` → `/api/stats` →
`/api/stats/success-rate-by-rocket` → `/api/stats/payload-distribution`.
Aucun secret, aucun appel LL2 direct. `/api/cache` n'est interrogé qu'en
**corroboration** d'une anomalie events (copié dans la tâche et le log,
jamais déclencheur).

| Endpoint | Signaux de fraîcheur | Anomalie déterministe (1er poll) | Seuil d'âge `fetchedAt` (backstop) |
|---|---|---|---|
| `/api/health` | `status` | `status != "ok"` → `contract` | — |
| `/api/events` | `total`, `stale`, `sampled`, `results` | `stale=true` → `stale` ; `sampled=true` → `sampled` ; champs absents → `contract` | aucun v1 (pas de `fetchedAt` au payload) |
| `/api/stats` | `fetchedAt`, `stale`, `source` | `stale=true` → `stale` ; `source="fallback"` → `fallback` ; contrat → `contract` | **150 min** (TTL 1 h + cooldown 1 h + 2×15 min) |
| `/api/stats/success-rate-by-rocket` | idem (`source` ∈ `ll2\|fallback`) | idem | **450 min** (TTL 6 h + 1 h + 30 min) |
| `/api/stats/payload-distribution` | idem | idem | **450 min** |

Règles qui comptent :

- `/api/events` avec `total=0, stale=false, sampled=false` est **sain**
  (« rien de prévu »), jamais alerté.
- Précedence des classes (fingerprint stable) :
  `contract` > `age-future` > `fallback` > `sampled` > `stale` > `age`.
  L'âge ne déclenche que si `stale=false` (backstop anti-contrat mensonger) ;
  `fetchedAt` dans le futur de plus de 5 min → `age-future`.
- **Transport** (timeout 60 s, DNS/TLS/TCP, HTTP ≠ 200 → classes `transport`
  / `http`) : alerte seulement après **2 polls consécutifs** en échec
  (compteur par endpoint dans le state, reset au premier succès) — absorbe
  les cold starts Render `free`. Le 1er échec émet
  `action=confirming-transport 1/2` sans créer de tâche.

## Anti-doublon (3 couches)

Fingerprint : `watchdog-freshness/<slug>/<classe>`, rappelé en 1ʳᵉ ligne du
body de la tâche (`watchdog-marker: ...`).

1. **Idempotency-key native** du CLI (`--idempotency-key <fingerprint>`) lors
   de la création.
2. **Pré-check liste** : avant création, recherche du marker exact dans
   titre+body des tâches ouvertes (statuts `ready, todo, running, review,
   blocked, scheduled, triage`) → `suppressed-open-task`.
3. **Cooldown 2 h** (state) : même fingerprint alerté il y a < 2 h et aucune
   tâche ouverte → `suppressed-cooldown` (couvre la fermeture rapide par un
   humain). Passé 2 h, anomalie persistante = nouveau cycle.

Si le CLI échoue pendant la création : `action=kanban-create-failed`, pas de
cooldown marqué, retentée au tick suivant. Exit toujours 0 hors crash interne
(traceback stderr + exit ≠ 0 → failure notice du job, volontairement conservée).

## Fichiers d'exécution

| Fichier | Rôle |
|---|---|
| `scripts/watchdog/spacex_freshness_check.py` (ce repo) | source canonique, reviewable |
| `~/.hermes/scripts/spacex_freshness_check.py` | copie **byte-identique** exécutée par le cron (contrainte `$HERMES_HOME/scripts`) |
| `~/.hermes/scripts/spacex-freshness-watchdog.state.json` | compteurs transport + cooldowns (écriture atomique ; absent/corrompu → repart à zéro) |
| `~/.hermes/scripts/spacex-freshness-watchdog.log` | 1 ligne JSON par run, horodatée UTC ISO, sain inclus |

Le `script_sha256` est imprimé dans chaque tâche d'anomalie et chaque log :
une dérive repo ↔ copie d'exécution se voit au prochain incident.

### Synchro repo → copie d'exécution

À chaque merge touchant `scripts/watchdog/` (et à l'activation) :

```bash
cp scripts/watchdog/spacex_freshness_check.py ~/.hermes/scripts/spacex_freshness_check.py
sha256sum scripts/watchdog/spacex_freshness_check.py ~/.hermes/scripts/spacex_freshness_check.py  # doivent être égaux
```

## CLI

```bash
python3 spacex_freshness_check.py [--dry-run] [--base-url URL]
    [--state-file PATH] [--log-file PATH] [--board spacex] [--timeout-s 60]
```

- `--dry-run` : aucune écriture (ni board, ni state, ni log) ; stdout =
  décisions par endpoint + la ligne de log « qui serait écrite ».
  Les actions y valent `would-create` / `suppressed-*` / `confirming-transport`.
- Défauts surchargeables par env : `SPACE_WATCHDOG_BASE_URL`,
  `SPACE_WATCHDOG_STATE`, `SPACE_WATCHDOG_LOG`, `SPACE_WATCHDOG_BOARD`.

## Tests

```bash
python3 -m unittest discover -s scripts/watchdog
```

Couvre : sain complet ; events vide sain ; `stale`/`sampled`/`fallback` ;
âge > seuil avec `stale=false` ; âge futur ; contrats par endpoint ;
HTTP 500 ×1 puis 200 (pas d'alerte), ×2 (alerte) ; timeout ×2 ;
dédup 2 exécutions = 1 tâche ; cooldown ; tâche ouverte portant le marker ;
échec de création sans cooldown ; dry-run sans écriture ; intégration
`main()` contre un stub HTTP local.

## Cron (créé EN PAUSE, activation par le hub)

Le job est créé en pause et ne doit être activé qu'après review (`t_911a1ed8`)
par le hub (`t_c1718575`). État au moment de l'implémentation : voir le rapport
de `t_7503271d` (id du job).

```bash
# Création (profile default, HERMES_HOME=/home/mathieu/.hermes) :
HERMES_HOME=/home/mathieu/.hermes hermes cron create \
  --name spacex-freshness-watchdog --no-agent \
  --script spacex_freshness_check.py --deliver local \
  --paused --paused-reason "créé en pause par t_7503271d ; activation hub t_c1718575 après review t_911a1ed8" \
  "every 15m"

# Activer / désactiver / supprimer :
HERMES_HOME=/home/mathieu/.hermes hermes cron resume <job_id>   # activation
HERMES_HOME=/home/mathieu/.hermes hermes cron pause <job_id>    # désactivation douce (rollback)
HERMES_HOME=/home/mathieu/.hermes hermes cron remove <job_id>   # suppression
HERMES_HOME=/home/mathieu/.hermes hermes cron list              # état (paused, prochain run)
```

Note d'activation (gate) : le script appelle `hermes kanban create/list` en
subprocess sans modifier l'environnement de l'enfant. Dans un contexte
« supervised child » (worker Kanban), le CLI refuse les mutations ; dans le
contexte cron `--no-agent` (aucun marqueur supervised), la création est
prouvée fonctionnelle (Phase 2 de `t_7503271d`, board jetable). Le hub doit
néanmoins vérifier le **premier run réel** après resume (tâches
events/stats/success-rate attendues si les anomalies persistent).
