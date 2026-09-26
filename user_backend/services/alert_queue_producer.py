"""Alert queue producer (M11): XADD alert events to the Redis stream read by the admin backend.

Field set is CONTRACTS.md §5; every value is a string. Never raises — a queue failure must
never block dispatch. Returns the stream id, or None on failure (logged).
"""
import json
import logging
from datetime import datetime, timezone

import redis

from user_backend.config import get_settings

log = logging.getLogger(__name__)

EVENT_TYPES = ("triggered", "resolved")
SOCKET_TIMEOUT_SECONDS = 2.0


def _str(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def build_fields(alert: dict, event_type: str) -> dict[str, str]:
    """Build the XADD field map. Accepts UUID/datetime objects or strings in `alert`."""
    if event_type not in EVENT_TYPES:
        raise ValueError(f"unknown event_type: {event_type!r}")
    breakdown = alert.get("confidence_breakdown")
    if not isinstance(breakdown, str):
        breakdown = json.dumps(breakdown if breakdown is not None else {}, default=str)
    resolved = event_type == "resolved"
    return {
        "event_type": event_type,
        "alert_event_id": _str(alert.get("id") or alert.get("alert_event_id")),
        "user_id": _str(alert.get("user_id")),
        "triggered_at": _str(alert.get("triggered_at")),
        "confidence_breakdown": breakdown,
        "location_lat": _str(alert.get("location_lat")),
        "location_lng": _str(alert.get("location_lng")),
        "resolution": _str(alert.get("resolution")) if resolved else "",
        "resolution_method": _str(alert.get("resolution_method")) if resolved else "",
        "resolved_at": _str(alert.get("resolved_at")) if resolved else "",
        "is_test": "true" if alert.get("is_test") else "false",
        "published_at": datetime.now(timezone.utc).isoformat(),
    }


def publish_alert_event(alert: dict, event_type: str) -> str | None:
    """XADD one event. Returns the stream id, or None on any failure (never raises)."""
    alert_id = None
    try:
        fields = build_fields(alert, event_type)
        alert_id = fields["alert_event_id"]
        settings = get_settings()
        client = redis.Redis.from_url(
            settings.alert_queue_url,
            decode_responses=True,
            socket_timeout=SOCKET_TIMEOUT_SECONDS,
            socket_connect_timeout=SOCKET_TIMEOUT_SECONDS,
        )
        try:
            stream_id = client.xadd(settings.alert_queue_stream, fields)
        finally:
            client.close()
        log.info("alert_event_id=%s queued %s as %s", alert_id, event_type, stream_id)
        return stream_id
    except Exception:
        log.exception("alert_event_id=%s queue publish (%s) failed", alert_id, event_type)
        return None
