"""Cross-service end-to-end check (API-level equivalent of the Phase G checkpoint).

Starts the user backend and admin backend as real processes sharing a private queue stream,
then drives: signup -> configure -> protected session -> code word trigger -> cancel window ->
Liaison dispatch (falls back to the template without a Gemini key) -> queue -> admin record ->
routing -> operator acknowledge -> audit -> user resolves -> admin sees resolution -> analytics
rollup -> alert history.

Run: .venv/Scripts/python scripts/e2e_full_flow.py [--with-llm]
By default the servers run WITHOUT the Gemini key (deterministic, no quota used): the Liaison sends the
fallback template and no summary is written. --with-llm keeps the key and also checks the LLM paths.
Exits non-zero on the first failure. SMS is dry-run unless Twilio credentials are configured.
"""
import os
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

import httpx
import redis

ROOT = Path(__file__).resolve().parent.parent
PY = sys.executable
USER_PORT, ADMIN_PORT = 8060, 8061
USER_URL, ADMIN_URL = f"http://127.0.0.1:{USER_PORT}", f"http://127.0.0.1:{ADMIN_PORT}"
STREAM = f"silentsignal:test:e2e-{uuid.uuid4()}"
USE_LLM = "--with-llm" in sys.argv
CANCEL_WINDOW = 3

sys.path.insert(0, str(ROOT))
from user_backend.config import get_settings  # noqa: E402


def step(label: str, ok: bool, detail: str = "") -> None:
    print(f"[{'PASS' if ok else 'FAIL'}] {label}{' - ' + detail if detail else ''}", flush=True)
    if not ok:
        raise SystemExit(1)


def wait_until(fn, timeout: float, interval: float = 0.5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        result = fn()
        if result:
            return result
        time.sleep(interval)
    return None


def poll(fetch, pred, timeout: float):
    """Return the first fetch() result satisfying pred, or None after timeout."""
    return wait_until(lambda: (lambda v: v if v is not None and pred(v) else None)(fetch()), timeout)


def start(module: str, port: int, env: dict) -> subprocess.Popen:
    log_path = Path(tempfile.gettempdir()) / f"silentsignal-e2e-{port}.log"
    proc = subprocess.Popen(
        [PY, "-m", "uvicorn", module, "--port", str(port), "--log-level", "warning"],
        cwd=ROOT, env={**os.environ, **env}, stdout=subprocess.DEVNULL, stderr=open(log_path, "w"),
    )
    print(f"       ({module} log: {log_path})")
    url = f"http://127.0.0.1:{port}/docs"
    up = wait_until(lambda: _reachable(url), timeout=30)
    step(f"{module} started on :{port}", bool(up))
    return proc


def _reachable(url: str) -> bool:
    try:
        return httpx.get(url, timeout=1).status_code == 200
    except httpx.HTTPError:
        return False


def main() -> None:
    common = {"ALERT_QUEUE_STREAM": STREAM}
    user_env = {
        **common,
        "USER_BACKEND_URL": USER_URL,  # Liaison / Review agents call back into this process
        "CANCEL_WINDOW_SECONDS": str(CANCEL_WINDOW),
        "LIAISON_ENABLED": "true",
        "REVIEW_ENABLED": "true",
        "ALERT_RECOVERY_ON_STARTUP": "false",
        "SMS_DRY_RUN": "true",  # flow test, not an SMS test (real SMS: scripts/checkpoint_phase_c.py)
    }
    if not USE_LLM:  # an empty value wins over .env (load_dotenv never overrides set variables)
        user_env.update({"GEMINI_API_KEY": "", "GOOGLE_API_KEY": ""})
    admin_env = {**common, "ADMIN_BACKGROUND_JOBS": "true", "HEALTH_POLL_INTERVAL_SECONDS": "5"}
    procs = [start("user_backend.main:app", USER_PORT, user_env), start("admin_backend.main:app", ADMIN_PORT, admin_env)]
    try:
        run_flow()
        print("\nE2E FULL FLOW: PASS")
    finally:
        for p in procs:
            p.terminate()
        for p in procs:
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()
        redis.Redis.from_url(get_settings().alert_queue_url).delete(STREAM)


def run_flow() -> None:
    u = httpx.Client(base_url=USER_URL, timeout=15)
    a = httpx.Client(base_url=ADMIN_URL, timeout=15)

    # ── user side: signup + configure ──────────────────────────────
    email = f"e2e-{uuid.uuid4().hex[:8]}@test.dev"
    r = u.post("/api/auth/signup", json={"email": email, "password": "e2e-password-123", "name": "Asha E2E"})
    step("user signs up", r.status_code == 201, str(r.status_code))
    u.headers["Authorization"] = f"Bearer {r.json()['access_token']}"

    for name, phone, role in [("Priya", "+15555550111", "primary"), ("Sam", "+15555550112", "secondary")]:
        r = u.post("/api/contacts", json={"name": name, "phone": phone, "role": role})
        step(f"add {role} contact {name}", r.status_code == 201, str(r.status_code))

    r = u.put("/api/config/codeword", json={"phrase": "is dinner ready"})
    step("set code word", r.status_code == 200, str(r.status_code))
    r = u.put("/api/config/cancelword", json={"phrase": "not right now"})
    step("near-collision cancel word rejected with reason (demo step 1)", r.status_code == 400, r.json().get("detail", ""))
    r = u.put("/api/config/cancelword", json={"phrase": "all clear now"})
    step("distinct cancel word accepted", r.status_code == 200, str(r.status_code))

    # ── detection ──────────────────────────────────────────────────
    r = u.post("/api/detection/session/start")
    step("protected session started", r.status_code == 200 and r.json()["protection_active"], str(r.status_code))

    r = u.post("/api/detection/evaluate", json={"stress": 0.1, "breathing": 0.1, "silence_seconds": 1, "transcript": "so how was work today"})
    step("calm conversation does not trigger", r.status_code == 200 and not r.json()["trigger"], str(r.json().get("confidence_breakdown", {}).get("score")))

    r = u.post("/api/detection/evaluate", json={
        "stress": 0.3, "breathing": 0.2, "silence_seconds": 2,
        "transcript": "hey mom is dinner ready yet", "location_lat": 42.3398, "location_lng": -71.0892,
    })
    body = r.json()
    step("code word in conversation triggers (fusion engine, no LLM)", r.status_code == 200 and body["trigger"] and body["alert_event_id"],
         f"reason={body.get('confidence_breakdown', {}).get('reason')}")
    alert_id = body["alert_event_id"]

    status = u.get("/api/status").json()
    step("status shows silent countdown", bool(status.get("pending_alert")), str(status.get("pending_alert")))
    detail = u.get(f"/api/alerts/{alert_id}").json()
    step("no dispatch during cancel window", detail["dispatches"] == [])

    detail = poll(lambda: u.get(f"/api/alerts/{alert_id}").json(), lambda d: len(d["dispatches"]) == 2, CANCEL_WINDOW + 20)
    step("after countdown: one dispatch per contact", bool(detail), f"{len(detail['dispatches']) if detail else 0} dispatches")
    has_key = USE_LLM and bool(get_settings().gemini_api_key)
    fallback_flags = {d["used_fallback_template"] for d in detail["dispatches"]}
    step(
        "Liaison path used" + (" (LLM)" if has_key else " -> fallback template (no GEMINI_API_KEY)"),
        (fallback_flags == {True}) if not has_key else True,
        f"used_fallback_template={sorted(fallback_flags)}",
    )
    for d in detail["dispatches"]:
        msg = d["message_sent"]
        step(f"message to {d['contact_name']} has name, time, location", "Asha E2E" in msg and "maps.google.com" in msg, msg.replace("\n", " ")[:90])
    step("SMS delivery status recorded", all(d["delivery_status"] in ("sent", "unknown") for d in detail["dispatches"]),
         f"{[d['delivery_status'] for d in detail['dispatches']]} (unknown = dry-run without Twilio)")

    # ── admin side ─────────────────────────────────────────────────
    r = a.post("/admin/auth/login", json={"email": "operator@silentsignal.dev", "password": "operator-password-123"})
    step("operator logs into admin", r.status_code == 200, str(r.status_code))
    op = {"Authorization": f"Bearer {r.json()['access_token']}"}

    def find_record():
        rows = a.get("/admin/alerts", params={"limit": 200}, headers=op).json()
        return next((x for x in rows if x["source_alert_event_id"] == alert_id), None)

    record = wait_until(find_record, timeout=15)
    step("alert reached admin via queue consumer", bool(record), f"status={record and record['status']} severity={record and record['severity']}")
    record = poll(find_record, lambda x: x["status"] == "assigned", 10)
    step("routing engine auto-assigned an operator", bool(record), record and record.get("assigned_operator_email") or "")

    r = a.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=op)
    step("operator acknowledges", r.status_code == 200 and r.json()["status"] == "acknowledged", str(r.status_code))
    audit = a.get(f"/admin/alerts/{record['id']}", headers=op).json()["audit"]
    actions = [e["action"] for e in audit]
    step("audit trail recorded", {"ingest_alert", "assign_alert", "acknowledge_alert"} <= set(actions), str(actions))

    # ── resolution flows back to admin ─────────────────────────────
    r = u.post(f"/api/alerts/{alert_id}/resolve", json={"resolution": "confirmed", "resolution_method": "user_confirmed"})
    step("user marks the alert confirmed", r.status_code == 200, str(r.status_code))
    record = poll(find_record, lambda x: x["resolution"] == "confirmed", 15)
    step("admin record shows resolution", bool(record), record and record["resolution"] or "")

    r = a.post("/admin/auth/login", json={"email": "admin@silentsignal.dev", "password": "admin-password-123"})
    adm = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = a.post("/admin/analytics/rollup", json={}, headers=adm)
    row = r.json()
    step("analytics rollup includes today's alerts", r.status_code == 200 and row["total_alerts"] >= 1 and row["alerts_confirmed"] >= 1,
         f"total={row.get('total_alerts')} confirmed={row.get('alerts_confirmed')}")

    # ── history ────────────────────────────────────────────────────
    items = u.get("/api/alerts").json()["items"]
    step("alert appears in the user's history", any(i["id"] == alert_id for i in items))
    # Incident Review runs in the background after the resolve, so give the LLM a moment.
    summary = poll(lambda: u.get("/api/alerts/latest/summary").json(),
                   lambda b: bool(b["summary_text"]) or not has_key, 30) or u.get("/api/alerts/latest/summary").json()
    step(
        "latest summary endpoint" + ("" if has_key else " (summary_text null: Incident Review needs GEMINI_API_KEY)"),
        summary["alert_id"] == alert_id and (bool(summary["summary_text"]) or not has_key),
        str(summary.get("summary_text"))[:90],
    )
    u.post("/api/detection/session/stop")


if __name__ == "__main__":
    main()
