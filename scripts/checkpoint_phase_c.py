"""Phase C checkpoint (C.CHECKPOINT) over HTTP against a live user backend.

Starts uvicorn on port 8020 (3 s cancel window, agents off, unique test queue stream), then:
signup -> contacts -> codeword/cancel word -> start session -> evaluate with the codeword ->
alert row + pending countdown -> countdown expires -> fallback dispatch per contact ->
`triggered` queue message seen by scripts/throwaway_consumer.py -> resolve -> `resolved` message ->
restart safety: second alert, server hard-killed during its countdown, restarted -> startup
recovery dispatches it. Kills the server and deletes the test stream afterwards.

Run: .venv/Scripts/python scripts/checkpoint_phase_c.py
Exits non-zero if any step fails.

Real SMS (SMS_DRY_RUN=false + Twilio credentials): the primary contact is TEST_SMS_TO (your own verified
number) and the other contact is fictional, so the checkpoint never texts anyone else. You'll get 2 texts
(the first alert and the restart-recovery alert).
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

import httpx  # noqa: E402
import redis  # noqa: E402

from user_backend.config import get_settings  # noqa: E402

PORT = 8020
BASE_URL = f"http://127.0.0.1:{PORT}"
CANCEL_WINDOW_SECONDS = 3
CODEWORD, CANCELWORD = "purple elephant", "all clear now"
LAT, LNG = 42.3398, -71.0892
STREAM = f"silentsignal:test:checkpoint-{uuid.uuid4()}"
REAL_SMS = not get_settings().sms_dry_run
TEST_SMS_TO = os.environ.get("TEST_SMS_TO", "").strip()


def fictional_phone() -> str:
    # NANP reserves 555-0100..0199 for fiction: never a real person's phone.
    n = uuid.uuid4().int
    return f"+1{201 + n % 789}55501{n // 789 % 100:02d}"

failures: list[str] = []


class StepFailed(Exception):
    pass


def check(label: str, ok: bool, detail: str = "", required: bool = True) -> None:
    print(f"[{'PASS' if ok else 'FAIL'}] {label}{' - ' + detail if detail else ''}", flush=True)
    if not ok:
        failures.append(label)
        if required:
            raise StepFailed(label)


def expect(resp: httpx.Response, status: int, label: str) -> dict:
    check(label, resp.status_code == status, f"HTTP {resp.status_code}" + ("" if resp.status_code == status else f" {resp.text[:300]}"))
    return resp.json() if resp.content else {}


def consume(count: int) -> list[dict]:
    proc = subprocess.run(
        [sys.executable, str(REPO_ROOT / "scripts" / "throwaway_consumer.py"), "--stream", STREAM,
         "--start", "0", "--count", str(count), "--timeout", "10"],
        capture_output=True, text=True, timeout=30, cwd=REPO_ROOT,
    )
    return [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]


def wait_until(fn, timeout: float):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(0.25)
    return None


def run_steps(http: httpx.Client, server: "Server") -> None:
    # 1. signup + contacts + words
    email = f"checkpoint-{uuid.uuid4()}@test.dev"
    body = expect(http.post("/api/auth/signup", json={"email": email, "password": "checkpoint-123",
                                                      "name": "Checkpoint User"}), 201, "signup")
    http.headers["Authorization"] = f"Bearer {body['access_token']}"
    if REAL_SMS:
        check("TEST_SMS_TO set (real SMS is on; only your own number is texted)", bool(TEST_SMS_TO),
              "set TEST_SMS_TO=+1... in .env or the environment" if not TEST_SMS_TO else TEST_SMS_TO[:-4] + "****")
    contacts = []
    for name, role in (("Priya", "primary"), ("Sam", "secondary")):
        phone = TEST_SMS_TO if REAL_SMS and role == "primary" else fictional_phone()
        contacts.append(expect(http.post("/api/contacts", json={"name": name, "phone": phone, "role": role}),
                               201, f"add contact {name} ({role})"))
    expect(http.put("/api/config/codeword", json={"phrase": CODEWORD}), 200, f"set codeword '{CODEWORD}'")
    expect(http.put("/api/config/cancelword", json={"phrase": CANCELWORD}), 200, f"set cancel word '{CANCELWORD}'")

    # 2. protection session
    expect(http.post("/api/detection/session/start"), 200, "start protection session")

    # 3. fusion trigger via codeword
    result = expect(http.post("/api/detection/evaluate", json={
        "transcript": f"hey, is the {CODEWORD} still there?", "stress": 0.2, "breathing": 0.1,
        "silence_seconds": 1, "location_lat": LAT, "location_lng": LNG}), 200, "evaluate with codeword")
    alert_id = result.get("alert_event_id")
    breakdown = result.get("confidence_breakdown") or {}
    check("fusion decided trigger (codeword)", result.get("trigger") is True and breakdown.get("codeword_used") is True,
          f"trigger={result.get('trigger')} reason={breakdown.get('reason')} alert_event_id={alert_id}")

    # 4. alert row written, nothing dispatched yet, countdown pending
    alert = expect(http.get(f"/api/alerts/{alert_id}"), 200, "alert_events row exists")
    check("no dispatch during cancel window", alert["dispatches"] == [] and alert["resolved_at"] is None)
    pending = http.get("/api/status").json().get("pending_alert") or {}
    check("status shows pending countdown", pending.get("alert_event_id") == alert_id,
          f"dispatch_at={pending.get('dispatch_at')}")

    # 5. countdown expires -> fallback dispatch to every contact
    print(f"       waiting for the {CANCEL_WINDOW_SECONDS}s cancel window to expire...", flush=True)
    dispatches = wait_until(
        lambda: (d := http.get(f"/api/alerts/{alert_id}").json()["dispatches"]) and len(d) == len(contacts) and d,
        CANCEL_WINDOW_SECONDS + 15,
    ) or []
    check("fallback dispatch row per contact", {d["contact_id"] for d in dispatches} == {c["id"] for c in contacts},
          f"{len(dispatches)} dispatch rows")
    check("all dispatches used fallback template", all(d["used_fallback_template"] for d in dispatches))
    check("message has name, timestamp and location link",
          all("Checkpoint User" in d["message_sent"] and "Detected at" in d["message_sent"]
              and f"https://maps.google.com/?q={LAT},{LNG}" in d["message_sent"] for d in dispatches),
          repr(dispatches[0]["message_sent"]) if dispatches else "")
    statuses = sorted({d["delivery_status"] for d in dispatches})
    if not REAL_SMS:
        print(f"[DRY-RUN] SMS not actually sent: SMS_DRY_RUN is on or Twilio credentials are missing "
              f"(delivery_status={statuses}). For real delivery set SMS_DRY_RUN=false and TEST_SMS_TO.",
              flush=True)
        check("delivery_status recorded as 'unknown' (dry-run)", statuses == ["unknown"])
    else:
        by_contact = {d["contact_id"]: d["delivery_status"] for d in dispatches}
        primary = next(c for c in contacts if c["role"] == "primary")
        # The fictional secondary number is expected to be refused by Twilio ('failed').
        check("real SMS sent via Twilio to TEST_SMS_TO", by_contact.get(primary["id"]) == "sent",
              f"delivery_status={by_contact}")
    s = http.get("/api/status").json()
    check("pending cleared, alert active", s["pending_alert"] is None and s["active_alert_id"] == alert_id)

    # 6. queue: triggered event observed by the throwaway consumer
    messages = [m for m in consume(1) if m["fields"]["alert_event_id"] == alert_id]
    check("throwaway consumer saw 'triggered' queue message",
          [m["fields"]["event_type"] for m in messages] == ["triggered"],
          json.dumps(messages[0]["fields"]) if messages else "no message")
    check("alert queue_published_at set",
          bool(wait_until(lambda: http.get(f"/api/alerts/{alert_id}").json()["queue_published_at"], 5)))

    # 7. resolve -> resolved event
    resolved = expect(http.post(f"/api/alerts/{alert_id}/resolve",
                                json={"resolution": "cancelled", "resolution_method": "app"}), 200,
                      "user resolves alert (cancelled, after dispatch)")
    check("alert resolved", resolved.get("resolution") == "cancelled" and resolved.get("resolved_at") is not None)
    events = [m["fields"]["event_type"] for m in consume(2) if m["fields"]["alert_event_id"] == alert_id]
    check("throwaway consumer saw 'resolved' queue message", events == ["triggered", "resolved"], str(events))
    check("active alert cleared", http.get("/api/status").json()["active_alert_id"] is None)

    # 8. restart safety: server dies during the countdown -> startup recovery still dispatches
    result = expect(http.post("/api/detection/evaluate", json={"transcript": CODEWORD}), 200,
                    "evaluate with codeword (second alert)")
    second_id = result.get("alert_event_id")
    check("second alert pending", result.get("trigger") is True and second_id is not None, f"alert_event_id={second_id}")
    server.stop()  # hard kill (TerminateProcess on Windows): the in-process countdown is lost
    check("server killed during cancel window", not _alive(http))
    server.start()
    check("server restarted", bool(wait_until(lambda: _alive(http), 30)))
    dispatches = wait_until(
        lambda: (d := http.get(f"/api/alerts/{second_id}").json()["dispatches"]) and len(d) == len(contacts) and d,
        CANCEL_WINDOW_SECONDS + 15,
    ) or []
    check("recovered countdown dispatched fallback to every contact after restart",
          {d["contact_id"] for d in dispatches} == {c["id"] for c in contacts}, f"{len(dispatches)} dispatch rows")
    expect(http.post(f"/api/alerts/{second_id}/resolve", json={"resolution": "cancelled"}), 200,
           "resolve second alert")

    expect(http.post("/api/detection/session/stop"), 200, "stop protection session")


class Server:
    """uvicorn on PORT with the checkpoint env; startup recovery stays enabled (production default)."""

    def __init__(self):
        self.env = {**os.environ, "CANCEL_WINDOW_SECONDS": str(CANCEL_WINDOW_SECONDS), "LIAISON_ENABLED": "false",
                    "REVIEW_ENABLED": "false", "ALERT_QUEUE_STREAM": STREAM}
        self.log = tempfile.NamedTemporaryFile(prefix="checkpoint_c_server_", suffix=".log", delete=False)
        self.proc = None

    def start(self) -> None:
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "user_backend.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
            cwd=REPO_ROOT, env=self.env, stdout=self.log, stderr=subprocess.STDOUT,
        )

    def stop(self) -> None:
        if self.proc is None:
            return
        self.proc.terminate()
        try:
            self.proc.wait(10)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait(10)
        self.proc = None


def main() -> int:
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", PORT)) == 0:
            print(f"[FAIL] port {PORT} already in use")
            return 1
    server = Server()
    server.start()
    r = redis.Redis.from_url(get_settings().alert_queue_url, decode_responses=True,
                             socket_timeout=3, socket_connect_timeout=3)
    print(f"Phase C checkpoint: server {BASE_URL}, stream {STREAM}", flush=True)
    try:
        with httpx.Client(base_url=BASE_URL, timeout=10) as http:
            up = wait_until(lambda: _alive(http), 30)
            check("user backend started on port 8020", bool(up))
            run_steps(http, server)
    except StepFailed:
        pass
    except Exception as exc:
        check("unexpected error", False, f"{type(exc).__name__}: {exc}", required=False)
    finally:
        server.stop()
        r.delete(STREAM)
        r.close()
        server.log.close()
    if failures:
        print("\n--- server log tail ---")
        print(Path(server.log.name).read_text(encoding="utf-8", errors="replace")[-3000:])
    os.unlink(server.log.name)
    print(f"\nPhase C checkpoint: {'FAIL' if failures else 'PASS'}"
          f"{' (' + ', '.join(failures) + ')' if failures else ''}; server stopped, test stream deleted.")
    return 1 if failures else 0


def _alive(http: httpx.Client) -> bool:
    try:
        return http.get("/openapi.json").status_code == 200
    except httpx.HTTPError:
        return False


if __name__ == "__main__":
    sys.exit(main())
