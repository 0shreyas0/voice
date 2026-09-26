"""Alert queue consumer (M18), CONTRACTS §5.

Reads the user backend's Redis Stream via consumer group `admin-backend` and mirrors each event
into admin_alert_records, keyed (idempotently) on source_alert_event_id:
  triggered -> INSERT ... ON CONFLICT DO NOTHING; if a new row was written, route it (F.5)
  resolved  -> upsert resolution / resolved_at (only the first resolution is recorded)
XACK happens only after the DB commit. Stale pending messages (e.g. from a crashed consumer)
are reclaimed with XAUTOCLAIM. Malformed messages are logged and acked (they can never succeed).

Standalone: .venv/Scripts/python -m admin_backend.services.alert_queue_consumer
"""
import json
import logging
import os
import socket
import threading
from datetime import datetime, timezone
from uuid import UUID

import redis

from admin_backend.config import get_settings
from admin_backend.db.database import get_conn, get_queue_redis
from admin_backend.services.alert_service import TARGET_TYPE, apply_routing
from admin_backend.services.audit_service import record_audit, system_actor_id

log = logging.getLogger(__name__)

GROUP = "admin-backend"
CONSUMER = f"admin-{socket.gethostname()}-{os.getpid()}"
STALE_PENDING_MS = 60_000
RESOLUTIONS = {"cancelled", "confirmed", "contact_acknowledged", "timed_out"}


def _timestamp(value: str) -> datetime:
    ts = datetime.fromisoformat(value)
    return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)


def parse_message(fields: dict) -> dict:
    """Validate and convert raw stream fields. Raises ValueError/KeyError on malformed input."""
    event_type = fields["event_type"]
    if event_type not in ("triggered", "resolved"):
        raise ValueError(f"unknown event_type {event_type!r}")
    resolution = fields.get("resolution") or None
    if event_type == "resolved" and resolution not in RESOLUTIONS:
        raise ValueError(f"invalid resolution {resolution!r}")
    return {
        "event_type": event_type,
        "source_alert_event_id": str(UUID(fields["alert_event_id"])),
        "user_id": str(UUID(fields["user_id"])),
        "triggered_at": _timestamp(fields["triggered_at"]),
        "confidence_breakdown": json.loads(fields.get("confidence_breakdown") or "null"),
        "location_lat": float(fields["location_lat"]) if fields.get("location_lat") else None,
        "location_lng": float(fields["location_lng"]) if fields.get("location_lng") else None,
        "resolution": resolution if event_type == "resolved" else None,
        "resolved_at": _timestamp(fields["resolved_at"]) if event_type == "resolved" and fields.get("resolved_at") else None,
        "is_test": fields.get("is_test") == "true",
    }


INSERT_SQL = """
    INSERT INTO admin_alert_records (source_alert_event_id, user_id, triggered_at, confidence_breakdown,
                                     location_lat, location_lng, resolution, resolved_at, is_test)
    VALUES (%(source_alert_event_id)s, %(user_id)s, %(triggered_at)s, %(confidence_breakdown)s,
            %(location_lat)s, %(location_lng)s, %(resolution)s, %(resolved_at)s, %(is_test)s)
"""


def process_message(fields: dict) -> dict:
    """Idempotently apply one queue event. Returns the admin_alert_records row (after routing)."""
    msg = parse_message(fields)
    params = {**msg, "confidence_breakdown": json.dumps(msg["confidence_breakdown"])}
    source_id = msg["source_alert_event_id"]
    with get_conn() as conn:
        if msg["event_type"] == "triggered":
            written = conn.execute(INSERT_SQL + " ON CONFLICT (source_alert_event_id) DO NOTHING RETURNING id", params).fetchone()
            action = "ingest_alert"
        else:
            written = conn.execute(
                INSERT_SQL + """ ON CONFLICT (source_alert_event_id) DO UPDATE
                  SET resolution = EXCLUDED.resolution, resolved_at = EXCLUDED.resolved_at
                  WHERE admin_alert_records.resolved_at IS NULL
                RETURNING id""",
                params,
            ).fetchone()
            action = "ingest_resolution"
        if written:
            record_audit(conn, system_actor_id(conn), action, TARGET_TYPE, written["id"],
                         {"source_alert_event_id": source_id, "resolution": msg["resolution"]})
    log.info("consumer alert_event_id=%s event=%s written=%s", source_id, msg["event_type"], bool(written))

    if written and msg["event_type"] == "triggered":
        try:
            with get_conn() as conn:
                apply_routing(conn, written["id"])
        except Exception:  # routing must never block ingestion; the escalation sweep retries it
            log.exception("routing failed alert_event_id=%s", source_id)

    with get_conn() as conn:
        return conn.execute("SELECT * FROM admin_alert_records WHERE source_alert_event_id = %s", (source_id,)).fetchone()


def ensure_group(client: redis.Redis, stream: str) -> None:
    try:
        client.xgroup_create(stream, GROUP, id="0", mkstream=True)
    except redis.ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise


def _handle(client: redis.Redis, stream: str, message_id: str, fields: dict) -> dict | None:
    record = None
    try:
        record = process_message(fields)
    except (KeyError, ValueError) as exc:
        log.error("dropping malformed message %s: %r", message_id, exc)
    client.xack(stream, GROUP, message_id)  # only reached after a successful commit (or a permanent reject)
    return record


def consume_once(block_ms: int = 1000, count: int = 10, min_idle_ms: int = STALE_PENDING_MS) -> list[dict]:
    """Reclaim stale pending messages, then read new ones. Returns the records processed."""
    client, stream = get_queue_redis(), get_settings().alert_queue_stream
    ensure_group(client, stream)
    _, claimed, _ = client.xautoclaim(stream, GROUP, CONSUMER, min_idle_time=min_idle_ms, start_id="0-0", count=count)
    batch = list(claimed)
    for _, messages in client.xreadgroup(GROUP, CONSUMER, {stream: ">"}, count=count, block=block_ms) or []:
        batch.extend(messages)
    records = []
    for message_id, fields in batch:
        record = _handle(client, stream, message_id, fields)
        if record is not None:
            records.append(record)
    return records


def run(stop: threading.Event) -> None:
    """Consume until `stop` is set. A failed batch stays pending and is reclaimed later."""
    while not stop.is_set():
        try:
            consume_once(block_ms=1000)
        except Exception:
            log.exception("alert queue consumer error")
            stop.wait(2)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    log.info("consuming %s as %s/%s", get_settings().alert_queue_stream, GROUP, CONSUMER)
    try:
        run(threading.Event())
    except KeyboardInterrupt:
        pass
