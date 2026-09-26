"""F.2 — queue consumer (idempotent ingest) and F.5 — routing wired into the consumer + sweep."""
import time
from datetime import datetime, timedelta, timezone

from admin_backend.db.database import get_conn, get_queue_redis
from admin_backend.services import alert_queue_consumer as consumer
from admin_backend.services.alert_service import sweep_open_alerts
from tests.admin_backend.helpers import audit_rows, fetch_record, insert_record, make_message


def _records_for(source_id: str) -> list[dict]:
    with get_conn() as conn:
        return conn.execute("SELECT * FROM admin_alert_records WHERE source_alert_event_id = %s", (source_id,)).fetchall()


def _pending(stream: str) -> int:
    return get_queue_redis().xpending(stream, consumer.GROUP)["pending"]


def _consume_until(source_id: str, timeout: float = 5.0) -> list[dict]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        consumer.consume_once(block_ms=500)
        if rows := _records_for(source_id):
            return rows
    return []


def test_fixture_message_reaches_admin_db_within_seconds(stream):
    msg = make_message()
    started = time.monotonic()
    get_queue_redis().xadd(stream, msg)
    rows = _consume_until(msg["alert_event_id"])
    elapsed = time.monotonic() - started

    assert len(rows) == 1 and elapsed < 5, elapsed
    row = rows[0]
    assert str(row["user_id"]) == msg["user_id"]
    assert row["confidence_breakdown"]["score"] == 0.62
    assert row["location_lat"] == 42.3601 and row["location_lng"] == -71.0589
    assert row["is_test"] is True and row["resolution"] is None
    assert _pending(stream) == 0, "message must be XACKed after commit"


def test_redelivery_creates_no_duplicate(stream):
    msg = make_message()
    client = get_queue_redis()
    client.xadd(stream, msg)
    client.xadd(stream, msg)  # the same event delivered twice
    _consume_until(msg["alert_event_id"])
    consumer.consume_once(block_ms=200)
    consumer.process_message(msg)  # and processed once more directly

    rows = _records_for(msg["alert_event_id"])
    assert len(rows) == 1
    ingests = [a for a in audit_rows(target_id=rows[0]["id"]) if a["action"] == "ingest_alert"]
    assert len(ingests) == 1
    assert _pending(stream) == 0


def test_resolved_event_records_resolution_once(stream):
    msg = make_message()
    record = consumer.process_message(msg)
    resolved_at = datetime.now(timezone.utc).replace(microsecond=0)
    resolved = make_message("resolved", alert_event_id=msg["alert_event_id"], user_id=msg["user_id"],
                            triggered_at=msg["triggered_at"], resolution="cancelled",
                            resolution_method="cancelword", resolved_at=resolved_at.isoformat())
    get_queue_redis().xadd(stream, resolved)
    get_queue_redis().xadd(stream, resolved)  # redelivery
    consumer.consume_once(block_ms=500)

    row = fetch_record(record["id"])
    assert row["resolution"] == "cancelled" and row["resolved_at"] == resolved_at
    assert len(_records_for(msg["alert_event_id"])) == 1
    assert [a["action"] for a in audit_rows(target_id=row["id"])].count("ingest_resolution") == 1


def test_stale_pending_message_is_reclaimed(stream):
    msg = make_message()
    client = get_queue_redis()
    client.xadd(stream, msg)
    consumer.ensure_group(client, stream)
    client.xreadgroup(consumer.GROUP, "crashed-consumer", {stream: ">"}, count=10)  # read, never acked
    assert _pending(stream) == 1

    consumer.consume_once(block_ms=100, min_idle_ms=0)
    assert len(_records_for(msg["alert_event_id"])) == 1
    assert _pending(stream) == 0


def test_malformed_message_is_acked_and_dropped(stream):
    get_queue_redis().xadd(stream, make_message(alert_event_id="not-a-uuid"))
    get_queue_redis().xadd(stream, {"unexpected": "shape"})
    assert consumer.consume_once(block_ms=500) == []
    assert _pending(stream) == 0


def test_new_record_is_routed_and_audited(stream):
    msg = make_message()
    get_queue_redis().xadd(stream, msg)
    row = _consume_until(msg["alert_event_id"])[0]

    assert row["status"] == "assigned" and row["assigned_operator_id"] is not None
    with get_conn() as conn:
        role = conn.execute("SELECT role FROM admin_accounts WHERE id = %s", (row["assigned_operator_id"],)).fetchone()["role"]
    assert role == "operator"
    audit = audit_rows(target_id=row["id"])
    assert [a["action"] for a in audit] == ["ingest_alert", "assign_alert"]
    assert {a["actor_email"] for a in audit} == {"system@silentsignal.internal"}
    assert audit[1]["details"]["rule_id"] and audit[1]["details"]["to"] == "assigned"


def test_sweep_escalates_unacknowledged_record():
    with get_conn() as conn:
        operator_id = conn.execute("SELECT id FROM admin_accounts WHERE email = 'operator@silentsignal.dev'").fetchone()["id"]
    stale = datetime.now(timezone.utc) - timedelta(minutes=10)
    record = insert_record(status="assigned", assigned_operator_id=operator_id, triggered_at=stale, received_at=stale)

    applied = dict(sweep_open_alerts())
    assert applied[str(record["id"])]["action"] == "escalate"
    assert fetch_record(record["id"])["status"] == "escalated"
    audit = audit_rows(target_id=record["id"])
    assert [(a["action"], a["actor_email"]) for a in audit] == [("escalate_alert", "system@silentsignal.internal")]
