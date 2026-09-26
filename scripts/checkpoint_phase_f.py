"""Phase F checkpoint (F.CHECKPOINT): fixture alert flows
queue -> admin DB record -> routed/assigned -> acknowledged via API -> audit row -> analytics rollup.

Run: .venv/Scripts/python scripts/checkpoint_phase_f.py
Uses a private stream (silentsignal:test:checkpoint:<uuid>, deleted afterwards) and a far-past,
previously empty UTC day for triggered_at, so live dashboards and the real queue are untouched.
Prints PASS/FAIL per step; exits non-zero on the first failure.
"""
import json
import os
import random
import sys
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["ALERT_QUEUE_STREAM"] = f"silentsignal:test:checkpoint:{uuid.uuid4()}"
os.environ["ADMIN_BACKGROUND_JOBS"] = "false"  # this script drives the consumer + rollup itself

from fastapi.testclient import TestClient  # noqa: E402

from admin_backend.db.database import get_conn, get_queue_redis  # noqa: E402
from admin_backend.main import app  # noqa: E402
from admin_backend.services import alert_queue_consumer  # noqa: E402
from admin_backend.services.analytics_rollup import run_rollup  # noqa: E402

SYSTEM = "system@silentsignal.internal"
OPERATOR = ("operator@silentsignal.dev", "operator-password-123")


class StepFailed(Exception):
    pass


def check(label: str, ok: bool, detail: str = "") -> None:
    print(f"[{'PASS' if ok else 'FAIL'}] {label}{' - ' + detail if detail else ''}")
    if not ok:
        raise StepFailed(label)


def empty_far_past_day() -> date:
    with get_conn() as conn:
        while True:
            day = date(1900, 1, 1) + timedelta(days=random.randrange(36_000))
            if not conn.execute("SELECT 1 FROM admin_alert_records WHERE (triggered_at AT TIME ZONE 'UTC')::date = %s",
                                (day,)).fetchone():
                return day


def records_for(source_id: str) -> list[dict]:
    with get_conn() as conn:
        return conn.execute("SELECT * FROM admin_alert_records WHERE source_alert_event_id = %s", (source_id,)).fetchall()


def audit_for(record_id) -> list[dict]:
    with get_conn() as conn:
        return conn.execute(
            "SELECT l.action, a.email FROM audit_log l JOIN admin_accounts a ON a.id = l.actor_id"
            " WHERE l.target_id = %s ORDER BY l.occurred_at, l.id",
            (record_id,),
        ).fetchall()


def run() -> None:
    stream = os.environ["ALERT_QUEUE_STREAM"]
    queue = get_queue_redis()
    client = TestClient(app)
    day = empty_far_past_day()
    triggered_at = datetime(day.year, day.month, day.day, 12, 0, tzinfo=timezone.utc)
    message = {
        "event_type": "triggered",
        "alert_event_id": str(uuid.uuid4()),
        "user_id": str(uuid.uuid4()),
        "triggered_at": triggered_at.isoformat(),
        "confidence_breakdown": json.dumps({"stress": 0.8, "breathing": 0.7, "silence_seconds": 20, "codeword_used": True,
                                            "score": 0.9, "threshold": 0.5, "sensitivity_level": "medium",
                                            "indicators": ["codeword", "stress", "breathing"]}),
        "location_lat": "42.3601",
        "location_lng": "-71.0589",
        "resolution": "",
        "resolution_method": "",
        "resolved_at": "",
        "is_test": "false",
        "published_at": datetime.now(timezone.utc).isoformat(),
    }
    print(f"stream={stream} alert_event_id={message['alert_event_id']} day={day}")

    stream_id = queue.xadd(stream, message)
    check("1. fixture 'triggered' message published", bool(stream_id), stream_id)

    started = time.monotonic()
    rows = []
    while not rows and time.monotonic() - started < 10:
        alert_queue_consumer.consume_once(block_ms=500)
        rows = records_for(message["alert_event_id"])
    pending = queue.xpending(stream, alert_queue_consumer.GROUP)["pending"]
    check("2. consumer wrote admin_alert_records row and XACKed", len(rows) == 1 and pending == 0,
          f"{time.monotonic() - started:.2f}s, pending={pending}")
    record = rows[0]

    queue.xadd(stream, message)
    alert_queue_consumer.consume_once(block_ms=500)
    check("3. redelivered message created no duplicate", len(records_for(message["alert_event_id"])) == 1)

    record = records_for(message["alert_event_id"])[0]
    routed = ("assign_alert", SYSTEM) in [(a["action"], a["email"]) for a in audit_for(record["id"])]
    check("4. routing engine assigned the record", record["status"] == "assigned" and record["assigned_operator_id"]
          is not None and routed, f"status={record['status']} operator={record['assigned_operator_id']}")

    login = client.post("/admin/auth/login", json={"email": OPERATOR[0], "password": OPERATOR[1]})
    check("5. operator login via API", login.status_code == 200, str(login.status_code))
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    detail = client.get(f"/admin/alerts/{record['id']}", headers=headers)
    check("6. alert visible via GET /admin/alerts/{id}", detail.status_code == 200 and detail.json()["severity"] == "high",
          f"status={detail.json().get('status')} severity={detail.json().get('severity')}")

    ack = client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=headers)
    check("7. operator acknowledged via PATCH /acknowledge",
          ack.status_code == 200 and ack.json()["status"] == "acknowledged", str(ack.status_code))

    actions = [(a["action"], a["email"]) for a in audit_for(record["id"])]
    check("8. audit rows written", actions == [("ingest_alert", SYSTEM), ("assign_alert", SYSTEM),
                                               ("acknowledge_alert", OPERATOR[0])], str(actions))

    rollup = run_rollup(day)
    check("9. analytics rollup reflects the alert", rollup["total_alerts"] == 1, str(rollup))


def main() -> int:
    try:
        run()
    except StepFailed:
        print("PHASE F CHECKPOINT: FAIL")
        return 1
    finally:
        get_queue_redis().delete(os.environ["ALERT_QUEUE_STREAM"])
    print("PHASE F CHECKPOINT: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
