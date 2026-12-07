#!/usr/bin/env python3
"""Watchdog de fraîcheur des endpoints publics SpaceX (spec t_a8a085da).

Cron Hermes durable `--no-agent`, cadence `every 15m`, `--deliver local`.
Silencieux quand tout est sain (stdout vide) ; en anomalie, ouvre UNE tâche
Kanban dédupliquée (board `spacex`, assignée `researcher`) et émet une ligne
`WATCHDOG-ANOMALY ...` sur stdout.

Stdlib uniquement. Aucun secret, aucun appel LL2 direct : seuls les endpoints
publics du dashboard sont pollés (+ `/api/cache` en corroboration events).

Voir README.md du même répertoire pour la table TTL → seuils, la procédure
de synchro de la copie d'exécution et l'activation du cron.
"""

import argparse
import copy
import hashlib
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

DEFAULT_BASE_URL = "https://spacex-mission-data.onrender.com"
DEFAULT_TIMEOUT_S = 60
DEFAULT_BOARD = "spacex"
CADENCE_MIN = 15
COOLDOWN_HOURS = 2
FUTURE_TOLERANCE_MIN = 5
OPEN_STATUSES = ("ready", "todo", "running", "review", "blocked", "scheduled", "triage")

# Ordre de poll imposé par la spec (§4) : health → events → stats → sous-stats.
# age_threshold_min = TTL + cooldown échec serveur (1 h) + 2 × cadence (30 min).
ENDPOINTS = [
    {
        "slug": "health",
        "path": "/api/health",
        "age_threshold_min": None,
        "source_enum": None,
    },
    {
        "slug": "events",
        "path": "/api/events",
        "age_threshold_min": None,  # pas de fetchedAt au payload → stale seul, v1
        "source_enum": None,
    },
    {
        "slug": "stats",
        "path": "/api/stats",
        "age_threshold_min": 60 + 60 + 2 * CADENCE_MIN,  # 150 min
        "source_enum": ("spacexnow", "fallback"),
    },
    {
        "slug": "stats-success-rate-by-rocket",
        "path": "/api/stats/success-rate-by-rocket",
        "age_threshold_min": 360 + 60 + 2 * CADENCE_MIN,  # 450 min
        "source_enum": ("ll2", "fallback"),
    },
    {
        "slug": "stats-payload-distribution",
        "path": "/api/stats/payload-distribution",
        "age_threshold_min": 360 + 60 + 2 * CADENCE_MIN,  # 450 min
        "source_enum": ("ll2", "fallback"),
    },
]
BY_SLUG = {e["slug"]: e for e in ENDPOINTS}


def iso_z(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(value):
    """Parse une date ISO (Z ou offset). Retourne un datetime UTC ou None."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def script_sha256():
    try:
        return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
    except OSError:
        return "unknown"


# ---------------------------------------------------------------------------
# Évaluation pure d'un payload (testable sans réseau)
# ---------------------------------------------------------------------------

def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def validate_contract(ep, payload):
    """Retourne la liste des champs requis absents/invalides (vide = contrat OK)."""
    missing = []
    if not isinstance(payload, dict):
        return ["<payload non-objet>"]
    slug = ep["slug"]
    if slug == "health":
        if payload.get("status") != "ok":
            missing.append("status")
    elif slug == "events":
        if not _is_int(payload.get("total")) or payload.get("total", -1) < 0:
            missing.append("total")
        if not isinstance(payload.get("stale"), bool):
            missing.append("stale")
        if not isinstance(payload.get("sampled"), bool):
            missing.append("sampled")
        if not isinstance(payload.get("results"), list):
            missing.append("results")
    else:  # stats et sous-stats
        if parse_iso(payload.get("fetchedAt")) is None:
            missing.append("fetchedAt")
        if not isinstance(payload.get("stale"), bool):
            missing.append("stale")
        if payload.get("source") not in ep["source_enum"]:
            missing.append("source")
    return missing


def extract_signals(ep, payload, now):
    """Signaux bruts réellement exposés par l'endpoint (jamais inventés)."""
    signals = {}
    if not isinstance(payload, dict):
        return signals
    slug = ep["slug"]
    if slug == "health":
        signals["status"] = payload.get("status")
    elif slug == "events":
        signals["total"] = payload.get("total")
        signals["stale"] = payload.get("stale")
        signals["sampled"] = payload.get("sampled")
    else:
        fetched = parse_iso(payload.get("fetchedAt"))
        signals["stale"] = payload.get("stale")
        signals["source"] = payload.get("source")
        signals["fetched_at"] = payload.get("fetchedAt")
        signals["fetched_at_age_min"] = (
            int((now - fetched).total_seconds() // 60) if fetched else None
        )
        if "fallbackAsOf" in payload:
            signals["fallbackAsOf"] = payload.get("fallbackAsOf")
    return signals


def evaluate_payload(ep, payload, now):
    """Décision déterministe pour un payload HTTP 200.

    Retourne (decision, klass, signals, missing, detail) avec decision dans
    {"sain", "anomalie"}. Précedence des classes (fingerprint stable) :
    contract > age-future > fallback > sampled > stale > age (backstop).
    """
    signals = extract_signals(ep, payload, now)
    missing = validate_contract(ep, payload)
    slug = ep["slug"]

    if missing:
        return ("anomalie", "contract", signals, missing,
                f"champs requis manquants/invalides: {', '.join(missing)}")

    if slug in ("stats", "stats-success-rate-by-rocket", "stats-payload-distribution"):
        fetched = parse_iso(payload.get("fetchedAt"))
        age_min = (now - fetched).total_seconds() / 60.0
        if age_min < -FUTURE_TOLERANCE_MIN:
            return ("anomalie", "age-future", signals, missing,
                    f"fetchedAt dans le futur de {-age_min:.0f} min "
                    f"(tolérance {FUTURE_TOLERANCE_MIN} min)")
        if payload.get("source") == "fallback":
            return ("anomalie", "fallback", signals, missing,
                    "source=fallback (snapshot de secours servi)")
        if payload.get("stale") is True:
            thr = ep["age_threshold_min"]
            return ("anomalie", "stale", signals, missing,
                    f"stale=true (âge fetchedAt {age_min:.0f} min, seuil {thr} min)")
        if ep["age_threshold_min"] is not None and age_min > ep["age_threshold_min"]:
            return ("anomalie", "age", signals, missing,
                    f"fetchedAt âge {age_min:.0f} min > seuil {ep['age_threshold_min']} min "
                    f"avec stale=false (backstop)")
        return ("sain", None, signals, missing, "")

    if slug == "events":
        # total=0 avec stale=false/sampled=false est SAIN (« rien de prévu »).
        if payload.get("sampled") is True:
            return ("anomalie", "sampled", signals, missing, "sampled=true")
        if payload.get("stale") is True:
            return ("anomalie", "stale", signals, missing, "stale=true")
        return ("sain", None, signals, missing, "")

    # health contractuellement valide (status == "ok") → sain
    return ("sain", None, signals, missing, "")


# ---------------------------------------------------------------------------
# Accès board Kanban (CLI hermes en subprocess, stubbable dans les tests)
# ---------------------------------------------------------------------------

class KanbanError(RuntimeError):
    pass


def _parse_created_id(stdout):
    """Extrait l'id de tâche de la sortie --json de `hermes kanban create`."""
    try:
        data = json.loads(stdout)
    except (ValueError, TypeError):
        m = re.search(r"\bt_[a-z0-9]+\b", stdout or "")
        return m.group(0) if m else None
    if isinstance(data, dict):
        if isinstance(data.get("id"), str):
            return data["id"]
        task = data.get("task")
        if isinstance(task, dict) and isinstance(task.get("id"), str):
            return task["id"]
    if isinstance(data, list) and data and isinstance(data[0], dict):
        return data[0].get("id")
    return None


class HermesKanbanBoard:
    def __init__(self, board=DEFAULT_BOARD, hermes_bin=None, timeout_s=120):
        self.board = board
        self.hermes_bin = hermes_bin or os.environ.get("HERMES_BIN") or "hermes"
        self.timeout_s = timeout_s

    def _run(self, args, input_text=None):
        try:
            proc = subprocess.run(
                [self.hermes_bin, "kanban", "--board", self.board] + args,
                input=input_text, capture_output=True, text=True,
                timeout=self.timeout_s,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise KanbanError(f"hermes kanban échec d'exécution: {exc}") from exc
        if proc.returncode != 0:
            raise KanbanError(
                f"hermes kanban {' '.join(args[:2])} rc={proc.returncode}: "
                f"{(proc.stderr or proc.stdout or '').strip()[:300]}"
            )
        return proc.stdout

    def find_open_by_marker(self, marker):
        """Cherche le marker exact dans titre+body des tâches ouvertes."""
        for status in OPEN_STATUSES:
            out = self._run(["list", "--status", status, "--json"])
            try:
                tasks = json.loads(out)
            except ValueError as exc:
                raise KanbanError(f"list --json illisible ({status}): {exc}") from exc
            if isinstance(tasks, dict):
                tasks = tasks.get("tasks") or tasks.get("items") or []
            for task in tasks or []:
                blob = f"{task.get('title') or ''}\n{task.get('body') or ''}"
                if marker in blob:
                    return task.get("id")
        return None

    def create_task(self, title, body, fingerprint):
        out = self._run(
            ["create", title, "--idempotency-key", fingerprint,
             "--assignee", "researcher", "--created-by", "spacex-watchdog",
             "--priority", "50", "--body-file", "-", "--json"],
            input_text=body,
        )
        task_id = _parse_created_id(out)
        if not task_id:
            raise KanbanError(f"create --json sans id exploitable: {out[:200]}")
        return task_id


# ---------------------------------------------------------------------------
# État (compteurs transport + cooldown) et journal
# ---------------------------------------------------------------------------

def fresh_state():
    return {"version": 1, "endpoints": {}, "last_run_utc": None}


def endpoint_state(state, slug):
    eps = state.setdefault("endpoints", {})
    entry = eps.setdefault(slug, {
        "consecutive_transport_failures": 0,
        "last_alert_at_utc": None,
        "last_fingerprint": None,
    })
    entry.setdefault("consecutive_transport_failures", 0)
    entry.setdefault("last_alert_at_utc", None)
    entry.setdefault("last_fingerprint", None)
    return entry


def load_state(path):
    """State absent/corrompu → repartir à zéro, ne jamais crasher."""
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if not isinstance(data, dict) or data.get("version") != 1:
            raise ValueError("version inattendue")
        data.setdefault("endpoints", {})
        return data
    except (OSError, ValueError):
        return fresh_state()


def save_state(path, state):
    """Écriture atomique (tmp + rename)."""
    path = Path(path)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def append_log(path, record):
    with open(path, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")


# ---------------------------------------------------------------------------
# Fetch HTTP (urllib stdlib)
# ---------------------------------------------------------------------------

class FetchResult:
    def __init__(self, http_status=None, payload=None, latency_ms=0,
                 error_kind=None, error=None):
        self.http_status = http_status
        self.payload = payload
        self.latency_ms = latency_ms
        self.error_kind = error_kind  # None | "http" | "transport"
        self.error = error


def fetch_url(base_url, path, timeout_s):
    url = base_url.rstrip("/") + path
    start = time.monotonic()
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json",
                                                   "User-Agent": "spacex-freshness-watchdog/1"})
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            body = resp.read()
            latency = int((time.monotonic() - start) * 1000)
            try:
                payload = json.loads(body.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                payload = None  # contrat : traité en aval comme payload invalide
            return FetchResult(http_status=resp.status, payload=payload,
                               latency_ms=latency)
    except urllib.error.HTTPError as exc:
        latency = int((time.monotonic() - start) * 1000)
        return FetchResult(http_status=exc.code, latency_ms=latency,
                           error_kind="http", error=f"HTTP {exc.code}")
    except (urllib.error.URLError, socket.timeout, TimeoutError, OSError) as exc:
        latency = int((time.monotonic() - start) * 1000)
        return FetchResult(latency_ms=latency, error_kind="transport",
                           error=f"{type(exc).__name__}: {exc}")


# ---------------------------------------------------------------------------
# Corps de la tâche d'anomalie (format spec §9)
# ---------------------------------------------------------------------------

def fingerprint(slug, klass):
    return f"watchdog-freshness/{slug}/{klass}"


def build_anomaly_body(ep, base_url, fetch, signals, missing, detail, checked_at,
                       sha256, cache_corrob=None):
    fp = fingerprint(ep["slug"], "x")  # remplacé par l'appelant via detail/klass
    lines = [
        f"endpoint: {ep['path']}",
        f"base_url: {base_url.rstrip('/')}",
        f"http_status: {fetch.http_status}",
        f"latency_ms: {fetch.latency_ms}",
        "signals_bruts:",
    ]
    for key, value in signals.items():
        lines.append(f"- {key}: {json.dumps(value, ensure_ascii=False)}")
    lines.append(f"- required_fields_missing: {json.dumps(missing)}")
    if cache_corrob:
        lines.append(f"- (events uniquement) cache_ll2_events: {cache_corrob}")
    return lines


def anomaly_title_body(ep, klass, base_url, fetch, signals, missing, detail,
                       checked_at, sha256, cache_corrob=None):
    fp = fingerprint(ep["slug"], klass)
    title = f"[Watchdog] {ep['path']} : {klass} (fraîcheur)"
    lines = [f"watchdog-marker: {fp}", f"checked_at_utc: {iso_z(checked_at)}"]
    lines += build_anomaly_body(ep, base_url, fetch, signals, missing, detail,
                                checked_at, sha256, cache_corrob)
    lines.append(f"decision: anomalie ({klass}) — {detail}")
    lines.append(f"script_sha256: {sha256}")
    lines.append(
        "Consigne: qualifier (researcher) ; si bug serveur/contrat confirmé, "
        "créer une tâche coder enfant de celle-ci, puis revue pr avant "
        "merge/activation. Ne pas fermer si l'anomalie persiste au re-check "
        "(le cooldown rouvrira un cycle)."
    )
    return title, "\n".join(lines) + "\n", fp


def cache_corrob_from_payload(cache_payload):
    """Extrait la ligne ll2:events de /api/cache (corroboration, jamais trigger)."""
    if not isinstance(cache_payload, dict):
        return None
    for src in cache_payload.get("sources") or []:
        if src.get("key") == "ll2:events":
            return (f"fetchedAt={src.get('fetchedAt')} fresh={src.get('fresh')} "
                    f"nextAttemptAt={src.get('nextAttemptAt')} "
                    f"nextAttemptReason={src.get('nextAttemptReason')}")
    return "ll2:events absent de /api/cache"


# ---------------------------------------------------------------------------
# Orchestration d'un poll complet (injectable pour les tests)
# ---------------------------------------------------------------------------

def run_checks(fetch_fn, board, state, now, base_url, sha256, dry_run=False):
    """fetch_fn(path) -> FetchResult. board: HermesKanbanBoard-like (ou None si
    dry_run sans board... en dry-run le pré-check reste possible en lecture).

    Retourne (results, stdout_lines) où results est la liste des enregistrements
    par endpoint destinée au journal. `state` est muté sauf en dry-run.
    """
    checked_at = iso_z(now)
    if dry_run:
        state = copy.deepcopy(state)  # dry-run : aucune mutation, même en mémoire
    results = []
    out_lines = []

    for ep in ENDPOINTS:
        slug = ep["slug"]
        entry = endpoint_state(state, slug)
        fetch = fetch_fn(ep["path"])

        record = {
            "endpoint": ep["path"],
            "http_status": fetch.http_status,
            "latency_ms": fetch.latency_ms,
            "signals": {},
            "decision": "sain",
            "class": None,
            "action": "sain",
        }

        # --- Transport (HTTP != 200 ou erreur réseau/timeout) : confirmation
        # sur 2 polls consécutifs avant alerte.
        if fetch.error_kind is not None or fetch.http_status != 200:
            klass = "http" if (fetch.error_kind == "http" or fetch.http_status not in (None, 200)) else "transport"
            if fetch.error_kind is None and fetch.http_status != 200:
                klass = "http"
            record["signals"] = {"error": fetch.error or f"HTTP {fetch.http_status}"}
            record["class"] = klass
            failures = entry["consecutive_transport_failures"] + 1
            if failures < 2:
                record["decision"] = "anomalie"
                record["action"] = f"confirming-transport {failures}/2"
                if not dry_run:
                    entry["consecutive_transport_failures"] = failures
                out_lines.append(
                    f"WATCHDOG-ANOMALY endpoint={ep['path']} class={klass} "
                    f"checked_at_utc={checked_at} fingerprint={fingerprint(slug, klass)} "
                    f"action=confirming-transport {failures}/2"
                )
                results.append(record)
                continue
            decision, found_class, signals, missing, detail = (
                "anomalie", klass, record["signals"], [],
                fetch.error or f"HTTP {fetch.http_status}")
        else:
            # Succès transport : reset du compteur, évaluation déterministe.
            if not dry_run:
                entry["consecutive_transport_failures"] = 0
            decision, found_class, signals, missing, detail = evaluate_payload(
                ep, fetch.payload, now)
            record["signals"] = signals

        if decision == "sain":
            record["action"] = "sain"
            results.append(record)
            continue

        # --- Anomalie actionnable : couches anti-doublon.
        record["decision"] = "anomalie"
        record["class"] = found_class
        fp = fingerprint(slug, found_class)
        marker = f"watchdog-marker: {fp}"

        cache_corrob = None
        if slug == "events" and fetch.http_status == 200:
            cache_fetch = fetch_fn("/api/cache")
            if cache_fetch.http_status == 200 and cache_fetch.payload is not None:
                cache_corrob = cache_corrob_from_payload(cache_fetch.payload)
                record["signals"]["cache_ll2_events"] = cache_corrob
            else:
                record["signals"]["cache_error"] = (
                    cache_fetch.error or f"HTTP {cache_fetch.http_status}")

        # Couche 2 : pré-check board (lecture seule, OK en dry-run).
        existing_id = None
        board_error = None
        if board is not None:
            try:
                existing_id = board.find_open_by_marker(marker)
            except KanbanError as exc:
                board_error = str(exc)

        if existing_id:
            record["action"] = "suppressed-open-task"
            record["task_id"] = existing_id
            out_lines.append(
                f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
                f"checked_at_utc={checked_at} fingerprint={fp} "
                f"action=suppressed-open-task task={existing_id}"
            )
            results.append(record)
            continue

        # Couche 3 : cooldown 2 h sur le même fingerprint.
        last_alert = parse_iso(entry.get("last_alert_at_utc"))
        if (entry.get("last_fingerprint") == fp and last_alert is not None
                and now - last_alert < timedelta(hours=COOLDOWN_HOURS)):
            record["action"] = "suppressed-cooldown"
            out_lines.append(
                f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
                f"checked_at_utc={checked_at} fingerprint={fp} "
                f"action=suppressed-cooldown"
            )
            results.append(record)
            continue

        if dry_run:
            record["action"] = "would-create"
            out_lines.append(
                f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
                f"checked_at_utc={checked_at} fingerprint={fp} "
                f"action=would-create"
            )
            results.append(record)
            continue

        if board is None or board_error:
            record["action"] = "kanban-create-failed"
            record["error"] = board_error or "board indisponible"
            out_lines.append(
                f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
                f"checked_at_utc={checked_at} fingerprint={fp} "
                f"action=kanban-create-failed error={record['error']}"
            )
            results.append(record)
            continue

        # Couche 1 : création avec idempotency-key native.
        title, body, _ = anomaly_title_body(
            ep, found_class, base_url, fetch, signals, missing, detail,
            now, sha256, cache_corrob)
        try:
            task_id = board.create_task(title, body, fp)
        except KanbanError as exc:
            record["action"] = "kanban-create-failed"
            record["error"] = str(exc)
            out_lines.append(
                f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
                f"checked_at_utc={checked_at} fingerprint={fp} "
                f"action=kanban-create-failed error={exc}"
            )
            results.append(record)
            continue

        entry["last_alert_at_utc"] = checked_at
        entry["last_fingerprint"] = fp
        record["action"] = "created"
        record["task_id"] = task_id
        out_lines.append(
            f"WATCHDOG-ANOMALY endpoint={ep['path']} class={found_class} "
            f"checked_at_utc={checked_at} fingerprint={fp} "
            f"action=created task={task_id}"
        )
        results.append(record)

    return results, out_lines


# ---------------------------------------------------------------------------
# Point d'entrée cron
# ---------------------------------------------------------------------------

def default_state_path():
    env = os.environ.get("SPACE_WATCHDOG_STATE")
    if env:
        return Path(env)
    return Path(__file__).resolve().parent / "spacex-freshness-watchdog.state.json"


def default_log_path():
    env = os.environ.get("SPACE_WATCHDOG_LOG")
    if env:
        return Path(env)
    return Path(__file__).resolve().parent / "spacex-freshness-watchdog.log"


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Watchdog de fraîcheur SpaceX (cron --no-agent, silence si sain)")
    parser.add_argument("--base-url",
                        default=os.environ.get("SPACE_WATCHDOG_BASE_URL", DEFAULT_BASE_URL),
                        help=f"défaut: {DEFAULT_BASE_URL} (env SPACE_WATCHDOG_BASE_URL)")
    parser.add_argument("--dry-run", action="store_true",
                        help="affiche les décisions sans écrire (ni board, ni state, ni log)")
    parser.add_argument("--state-file", default=None,
                        help="défaut: <script_dir>/spacex-freshness-watchdog.state.json "
                             "(env SPACE_WATCHDOG_STATE)")
    parser.add_argument("--log-file", default=None,
                        help="défaut: <script_dir>/spacex-freshness-watchdog.log "
                             "(env SPACE_WATCHDOG_LOG)")
    parser.add_argument("--board", default=os.environ.get("SPACE_WATCHDOG_BOARD", DEFAULT_BOARD),
                        help=f"board Kanban des tâches d'anomalie (défaut: {DEFAULT_BOARD})")
    parser.add_argument("--timeout-s", type=int, default=DEFAULT_TIMEOUT_S,
                        help=f"timeout par requête en secondes (défaut: {DEFAULT_TIMEOUT_S})")
    args = parser.parse_args(argv)

    start = time.monotonic()
    now = datetime.now(timezone.utc)
    sha = script_sha256()
    state_path = Path(args.state_file) if args.state_file else default_state_path()
    log_path = Path(args.log_file) if args.log_file else default_log_path()
    state = load_state(state_path)

    def fetch_fn(path):
        return fetch_url(args.base_url, path, args.timeout_s)

    board = HermesKanbanBoard(board=args.board)
    results, out_lines = run_checks(
        fetch_fn, board, state, now, args.base_url, sha, dry_run=args.dry_run)

    duration_ms = int((time.monotonic() - start) * 1000)
    log_record = {
        "checked_at_utc": iso_z(now),
        "dry_run": bool(args.dry_run),
        "script_sha256": sha,
        "results": results,
        "duration_ms": duration_ms,
    }

    if args.dry_run:
        print(f"DRY-RUN checked_at_utc={iso_z(now)} base_url={args.base_url} script_sha256={sha}")
        for rec in results:
            print(f"DRY-RUN endpoint={rec['endpoint']} decision={rec['decision']} "
                  f"class={rec['class']} action={rec['action']} "
                  f"http_status={rec['http_status']} latency_ms={rec['latency_ms']} "
                  f"signals={json.dumps(rec['signals'], ensure_ascii=False, sort_keys=True)}")
        print(f"DRY-RUN log_line={json.dumps(log_record, ensure_ascii=False, sort_keys=True)}")
        return 0

    state["last_run_utc"] = iso_z(now)
    try:
        save_state(state_path, state)
    except OSError as exc:
        print(f"state write failed: {exc}", file=sys.stderr)
    try:
        append_log(log_path, log_record)
    except OSError as exc:
        print(f"log write failed: {exc}", file=sys.stderr)
    for line in out_lines:
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
