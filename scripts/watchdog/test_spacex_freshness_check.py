"""Tests unitaires du watchdog de fraîcheur (fixtures, réseau mocké/stub local).

Lancement : python3 -m unittest discover -s scripts/watchdog
"""

import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import spacex_freshness_check as wd

NOW = datetime(2026, 12, 7, 22, 30, tzinfo=timezone.utc)
BASE = "http://stub.local"


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def healthy_payloads():
    return {
        "/api/health": {"status": "ok"},
        "/api/events": {"total": 3, "stale": False, "sampled": False,
                        "results": [{"id": 1}]},
        "/api/stats": {"fetchedAt": iso(NOW - timedelta(minutes=10)),
                       "stale": False, "source": "spacexnow"},
        "/api/stats/success-rate-by-rocket": {
            "fetchedAt": iso(NOW - timedelta(hours=1)),
            "stale": False, "source": "ll2"},
        "/api/stats/payload-distribution": {
            "fetchedAt": iso(NOW - timedelta(hours=1)),
            "stale": False, "source": "ll2"},
        "/api/cache": {"sources": [{
            "key": "ll2:events", "fetchedAt": iso(NOW - timedelta(minutes=5)),
            "fresh": True, "nextAttemptAt": iso(NOW + timedelta(minutes=5)),
            "nextAttemptReason": "Cache freshness window"}]},
    }


def ok(payload):
    return wd.FetchResult(http_status=200, payload=payload, latency_ms=10)


class FakeFetch:
    """Réponses par chemin ; une liste agit comme file consommée poll après poll."""

    def __init__(self, mapping):
        self.mapping = mapping
        self.calls = []

    def __call__(self, path):
        self.calls.append(path)
        value = self.mapping[path]
        if isinstance(value, list):
            value = value.pop(0) if len(value) > 1 else value[0]
        if isinstance(value, dict):
            return ok(value)
        return value


class FakeBoard:
    def __init__(self, seed_tasks=None, fail_create=False):
        self.tasks = seed_tasks or []
        self.fail_create = fail_create
        self.create_calls = 0

    def find_open_by_marker(self, marker):
        for task in self.tasks:
            if marker in f"{task.get('title', '')}\n{task.get('body', '')}":
                return task["id"]
        return None

    def create_task(self, title, body, fingerprint):
        self.create_calls += 1
        if self.fail_create:
            raise wd.KanbanError("boom CLI")
        for task in self.tasks:  # idempotence native simulée
            if task.get("idempotency_key") == fingerprint:
                return task["id"]
        task_id = f"t_fake{len(self.tasks) + 1:02d}"
        self.tasks.append({"id": task_id, "title": title, "body": body,
                           "idempotency_key": fingerprint, "status": "ready"})
        return task_id


def run_once(mapping, board=None, state=None, dry_run=False, now=NOW):
    state = state if state is not None else wd.fresh_state()
    board = board if board is not None else FakeBoard()
    fetch = FakeFetch(mapping)
    results, lines = wd.run_checks(fetch, board, state, now, BASE, "deadbeef",
                                   dry_run=dry_run)
    return results, lines, board, state, fetch


def by_endpoint(results, path):
    return next(r for r in results if r["endpoint"] == path)


class TestHealthy(unittest.TestCase):
    def test_sain_complet(self):
        results, lines, board, _, _ = run_once(healthy_payloads())
        self.assertTrue(all(r["decision"] == "sain" for r in results))
        self.assertEqual(lines, [])
        self.assertEqual(board.create_calls, 0)

    def test_events_vide_sain(self):
        payloads = healthy_payloads()
        payloads["/api/events"] = {"total": 0, "stale": False,
                                   "sampled": False, "results": []}
        results, lines, board, _, _ = run_once(payloads)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["decision"], "sain")
        self.assertEqual(lines, [])
        self.assertEqual(board.create_calls, 0)


class TestDeterministicAnomalies(unittest.TestCase):
    def test_events_stale_vide_anomalie(self):
        payloads = healthy_payloads()
        payloads["/api/events"] = {"total": 0, "stale": True,
                                   "sampled": False, "results": []}
        results, _, board, _, fetch = run_once(payloads)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual((rec["decision"], rec["class"], rec["action"]),
                         ("anomalie", "stale", "created"))
        self.assertEqual(board.create_calls, 1)
        # Corroboration /api/cache enregistrée, jamais déclencheur.
        self.assertIn("/api/cache", fetch.calls)
        self.assertIn("cache_ll2_events", rec["signals"])
        self.assertIn("fresh=True", rec["signals"]["cache_ll2_events"])

    def test_events_sampled(self):
        payloads = healthy_payloads()
        payloads["/api/events"] = {"total": 5, "stale": False,
                                   "sampled": True, "results": []}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/events")["class"], "sampled")
        self.assertEqual(board.create_calls, 1)

    def test_stats_stale(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW - timedelta(minutes=30)),
                                  "stale": True, "source": "spacexnow"}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["class"], "stale")
        self.assertEqual(board.create_calls, 1)

    def test_stats_fallback_precedence_sur_stale(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW - timedelta(hours=3)),
                                  "stale": True, "source": "fallback",
                                  "fallbackAsOf": "2026-01-01T00:00:00Z"}
        results, _, _, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["class"], "fallback")

    def test_age_backstop_stale_false(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW - timedelta(hours=3)),
                                  "stale": False, "source": "spacexnow"}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["class"], "age")
        self.assertEqual(board.create_calls, 1)

    def test_age_sous_seuil_sain(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW - timedelta(hours=2)),
                                  "stale": False, "source": "spacexnow"}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["decision"], "sain")
        self.assertEqual(board.create_calls, 0)

    def test_sous_stats_age_7h30(self):
        payloads = healthy_payloads()
        path = "/api/stats/success-rate-by-rocket"
        payloads[path] = {"fetchedAt": iso(NOW - timedelta(hours=8)),
                          "stale": False, "source": "ll2"}
        results, _, _, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, path)["class"], "age")
        payloads[path] = {"fetchedAt": iso(NOW - timedelta(hours=7)),
                          "stale": False, "source": "ll2"}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, path)["decision"], "sain")
        self.assertEqual(board.create_calls, 0)

class TestAgeFuture(unittest.TestCase):
    def test_futur_au_dela_tolerance(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW + timedelta(minutes=10)),
                                  "stale": False, "source": "spacexnow"}
        results, _, _, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["class"], "age-future")

    def test_futur_dans_tolerance_sain(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW + timedelta(minutes=3)),
                                  "stale": False, "source": "spacexnow"}
        results, _, board, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/stats")["decision"], "sain")
        self.assertEqual(board.create_calls, 0)


class TestContract(unittest.TestCase):
    def _class(self, path, payload):
        payloads = healthy_payloads()
        payloads[path] = payload
        results, _, _, _, _ = run_once(payloads)
        return by_endpoint(results, path)["class"]

    def test_health_sans_status(self):
        self.assertEqual(self._class("/api/health", {}), "contract")

    def test_health_status_degrade(self):
        self.assertEqual(self._class("/api/health", {"status": "degraded"}), "contract")

    def test_events_sans_sampled(self):
        self.assertEqual(self._class(
            "/api/events", {"total": 1, "stale": False, "results": []}), "contract")

    def test_events_total_bool_rejete(self):
        self.assertEqual(self._class(
            "/api/events", {"total": True, "stale": False,
                            "sampled": False, "results": []}), "contract")

    def test_stats_sans_fetchedat(self):
        self.assertEqual(self._class(
            "/api/stats", {"stale": False, "source": "spacexnow"}), "contract")

    def test_stats_source_hors_enum(self):
        self.assertEqual(self._class(
            "/api/stats", {"fetchedAt": iso(NOW), "stale": False,
                           "source": "ll2"}), "contract")

    def test_payload_non_json(self):
        # HTTP 200 mais corps non-JSON → payload None → contract.
        payloads = healthy_payloads()
        payloads["/api/health"] = wd.FetchResult(http_status=200, payload=None)
        results, _, _, _, _ = run_once(payloads)
        self.assertEqual(by_endpoint(results, "/api/health")["class"], "contract")


class TestTransportConfirmation(unittest.TestCase):
    def test_http500_puis_200_pas_alerte(self):
        payloads = healthy_payloads()
        payloads["/api/health"] = [
            wd.FetchResult(http_status=500, error_kind="http", error="HTTP 500"),
            ok({"status": "ok"})]
        state = wd.fresh_state()
        board = FakeBoard()
        results, _, board, state, _ = run_once(payloads, board, state)
        rec = by_endpoint(results, "/api/health")
        self.assertEqual(rec["action"], "confirming-transport 1/2")
        self.assertEqual(board.create_calls, 0)
        self.assertEqual(
            state["endpoints"]["health"]["consecutive_transport_failures"], 1)
        # Deuxième poll sain : compteur reset, toujours aucune tâche.
        results, _, board, state, _ = run_once(payloads, board, state)
        rec = by_endpoint(results, "/api/health")
        self.assertEqual(rec["decision"], "sain")
        self.assertEqual(board.create_calls, 0)
        self.assertEqual(
            state["endpoints"]["health"]["consecutive_transport_failures"], 0)

    def test_http500_x2_alerte_http(self):
        payloads = healthy_payloads()
        payloads["/api/health"] = wd.FetchResult(
            http_status=500, error_kind="http", error="HTTP 500")
        state = wd.fresh_state()
        board = FakeBoard()
        run_once(payloads, board, state)
        results, lines, board, state, _ = run_once(payloads, board, state)
        rec = by_endpoint(results, "/api/health")
        self.assertEqual((rec["class"], rec["action"]), ("http", "created"))
        self.assertEqual(board.create_calls, 1)
        self.assertTrue(any("action=created" in l for l in lines))

    def test_timeout_x2_alerte_transport(self):
        payloads = healthy_payloads()
        payloads["/api/health"] = wd.FetchResult(
            error_kind="transport", error="TimeoutError: timed out")
        state = wd.fresh_state()
        board = FakeBoard()
        run_once(payloads, board, state)
        results, _, board, _, _ = run_once(payloads, board, state)
        rec = by_endpoint(results, "/api/health")
        self.assertEqual((rec["class"], rec["action"]), ("transport", "created"))
        self.assertEqual(board.create_calls, 1)


class TestAntiDoublon(unittest.TestCase):
    def _events_stale(self):
        payloads = healthy_payloads()
        payloads["/api/events"] = {"total": 0, "stale": True,
                                   "sampled": False, "results": []}
        return payloads

    def test_deux_executions_une_seule_tache(self):
        board = FakeBoard()
        state = wd.fresh_state()
        run_once(self._events_stale(), board, state)
        results, lines, board, _, _ = run_once(self._events_stale(), board, state)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "suppressed-open-task")
        self.assertEqual(len(board.tasks), 1)
        self.assertTrue(any("suppressed-open-task" in l for l in lines))

    def test_tache_ouverte_portant_marker_supprime(self):
        board = FakeBoard(seed_tasks=[{
            "id": "t_existing", "title": "[Watchdog] /api/events : stale (fraîcheur)",
            "body": "watchdog-marker: watchdog-freshness/events/stale\nautre ligne",
            "idempotency_key": "watchdog-freshness/events/stale",
            "status": "ready"}])
        results, _, board, _, _ = run_once(self._events_stale(), board)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "suppressed-open-task")
        self.assertEqual(rec["task_id"], "t_existing")
        self.assertEqual(board.create_calls, 0)

    def test_cooldown_30min_tache_fermee_supprime(self):
        state = wd.fresh_state()
        entry = wd.endpoint_state(state, "events")
        entry["last_alert_at_utc"] = iso(NOW - timedelta(minutes=30))
        entry["last_fingerprint"] = "watchdog-freshness/events/stale"
        results, _, board, _, _ = run_once(self._events_stale(), FakeBoard(), state)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "suppressed-cooldown")
        self.assertEqual(board.create_calls, 0)

    def test_cooldown_expire_nouvelle_tache(self):
        state = wd.fresh_state()
        entry = wd.endpoint_state(state, "events")
        entry["last_alert_at_utc"] = iso(NOW - timedelta(hours=3))
        entry["last_fingerprint"] = "watchdog-freshness/events/stale"
        results, _, board, _, _ = run_once(self._events_stale(), FakeBoard(), state)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "created")
        self.assertEqual(board.create_calls, 1)

    def test_create_failed_pas_de_cooldown(self):
        board = FakeBoard(fail_create=True)
        state = wd.fresh_state()
        results, lines, _, state, _ = run_once(self._events_stale(), board, state)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "kanban-create-failed")
        self.assertIsNone(state["endpoints"]["events"]["last_alert_at_utc"])
        self.assertTrue(any("kanban-create-failed" in l for l in lines))


class TestDryRun(unittest.TestCase):
    def test_dry_run_ne_cree_rien_et_ne_mute_pas_state(self):
        payloads = healthy_payloads()
        payloads["/api/events"] = {"total": 0, "stale": True,
                                   "sampled": False, "results": []}
        state = wd.fresh_state()
        results, lines, board, state, _ = run_once(payloads, dry_run=True, state=state)
        rec = by_endpoint(results, "/api/events")
        self.assertEqual(rec["action"], "would-create")
        self.assertEqual(board.create_calls, 0)
        self.assertEqual(state, wd.fresh_state())
        self.assertTrue(any("action=would-create" in l for l in lines))


class TestFormatTache(unittest.TestCase):
    def test_titre_body_marker_sha(self):
        payloads = healthy_payloads()
        payloads["/api/stats"] = {"fetchedAt": iso(NOW - timedelta(hours=5)),
                                  "stale": True, "source": "spacexnow"}
        _, _, board, _, _ = run_once(payloads)
        self.assertEqual(len(board.tasks), 1)
        task = board.tasks[0]
        self.assertEqual(task["title"], "[Watchdog] /api/stats : stale (fraîcheur)")
        self.assertTrue(task["body"].startswith(
            "watchdog-marker: watchdog-freshness/stats/stale\n"))
        self.assertIn("script_sha256: deadbeef", task["body"])
        self.assertIn("checked_at_utc: 2026-12-07T22:30:00Z", task["body"])
        self.assertIn("Consigne:", task["body"])


class TestStateEtLog(unittest.TestCase):
    def test_state_corrompu_repart_a_zero(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.json"
            path.write_text("{pas du json", encoding="utf-8")
            self.assertEqual(wd.load_state(path), wd.fresh_state())
            path.write_text(json.dumps({"version": 99}), encoding="utf-8")
            self.assertEqual(wd.load_state(path), wd.fresh_state())

    def test_state_roundtrip_atomique(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "state.json"
            state = wd.fresh_state()
            wd.endpoint_state(state, "events")["consecutive_transport_failures"] = 1
            wd.save_state(path, state)
            self.assertEqual(wd.load_state(path), state)
            self.assertFalse(Path(str(path) + ".tmp").exists())


class StubHandler(BaseHTTPRequestHandler):
    payloads = {}

    def do_GET(self):
        body = json.dumps(self.payloads.get(self.path, {})).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class TestMainAvecStubHttp(unittest.TestCase):
    """Intégration : vrai HTTP local, vrai main(), fichiers state/log temporaires."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state_path = Path(self.tmp.name) / "state.json"
        self.log_path = Path(self.tmp.name) / "watchdog.log"
        # Le stub sert des fetchedAt « frais » relatifs au vrai now du main.
        now = datetime.now(timezone.utc)
        base_payloads = healthy_payloads()
        for path in ("/api/stats", "/api/stats/success-rate-by-rocket",
                     "/api/stats/payload-distribution"):
            base_payloads[path]["fetchedAt"] = iso(now - timedelta(minutes=5))
        StubHandler.payloads = base_payloads
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), StubHandler)
        self.thread = Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def _main_args(self, extra):
        return ["--base-url", self.base_url, "--state-file", str(self.state_path),
                "--log-file", str(self.log_path)] + extra

    def test_main_sain_silencieux_log_et_state_ecrits(self):
        out = io.StringIO()
        with redirect_stdout(out):
            rc = wd.main(self._main_args([]))
        self.assertEqual(rc, 0)
        self.assertEqual(out.getvalue(), "")  # silence si sain
        record = json.loads(self.log_path.read_text(encoding="utf-8").strip())
        self.assertEqual(record["decision"] if "decision" in record else "sain", "sain")
        self.assertTrue(all(r["decision"] == "sain" for r in record["results"]))
        self.assertTrue(self.state_path.exists())

    def test_main_dry_run_aucune_ecriture(self):
        out = io.StringIO()
        with redirect_stdout(out):
            rc = wd.main(self._main_args(["--dry-run"]))
        self.assertEqual(rc, 0)
        text = out.getvalue()
        self.assertIn("DRY-RUN endpoint=/api/health decision=sain", text)
        self.assertIn("script_sha256=", text)
        self.assertFalse(self.state_path.exists())
        self.assertFalse(self.log_path.exists())


if __name__ == "__main__":
    unittest.main()
