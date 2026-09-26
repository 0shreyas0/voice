"""Producer tests use a unique stream per test (never the real silentsignal:alert_events) and delete it."""
import json
import socket
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import redis

from user_backend.config import get_settings
from user_backend.services.alert_queue_producer import build_fields, publish_alert_event

REPO_ROOT = Path(__file__).resolve().parents[2]
CONSUMER = REPO_ROOT / "scripts" / "throwaway_consumer.py"

FIELDS = {
    "event_type", "alert_event_id", "user_id", "triggered_at", "confidence_breakdown", "location_lat",
    "location_lng", "resolution", "resolution_method", "resolved_at", "is_test", "published_at",
}
BREAKDOWN = {"stress": 0.9, "breathing": 0.85, "silence_seconds": 25.0, "codeword_used": False,
             "score": 0.915, "threshold": 0.6, "sensitivity_level": "medium",
             "indicators": ["stress", "breathing", "silence"]}


def make_alert(**overrides):
    alert = {
        "id": uuid.uuid4(),
        "user_id": uuid.uuid4(),
        "triggered_at": datetime(2026, 9, 26, 22, 5, tzinfo=timezone.utc),
        "resolved_at": None,
        "resolution": None,
        "resolution_method": None,
        "confidence_breakdown": BREAKDOWN,
        "location_lat": 42.3398,
        "location_lng": -71.0892,
        "is_test": False,
    }
    alert.update(overrides)
    return alert


@pytest.fixture
def stream(monkeypatch):
    name = f"silentsignal:test:{uuid.uuid4()}"
    monkeypatch.setenv("ALERT_QUEUE_STREAM", name)
    r = redis.Redis.from_url(get_settings().alert_queue_url, decode_responses=True,
                             socket_timeout=3, socket_connect_timeout=3)
    yield name, r
    r.delete(name)
    r.close()


# ── build_fields (no Redis) ──────────────────────────────────────────────────

def test_triggered_fields_from_python_objects():
    alert = make_alert(resolution="cancelled", resolved_at=datetime.now(timezone.utc))
    fields = build_fields(alert, "triggered")
    assert set(fields) == FIELDS
    assert all(isinstance(v, str) for v in fields.values())
    assert fields["event_type"] == "triggered"
    assert fields["alert_event_id"] == str(alert["id"])
    assert fields["user_id"] == str(alert["user_id"])
    assert fields["triggered_at"] == "2026-09-26T22:05:00+00:00"
    assert json.loads(fields["confidence_breakdown"]) == BREAKDOWN
    assert (fields["location_lat"], fields["location_lng"]) == ("42.3398", "-71.0892")
    assert fields["resolution"] == fields["resolution_method"] == fields["resolved_at"] == ""  # always "" for triggered
    assert fields["is_test"] == "false"
    assert datetime.fromisoformat(fields["published_at"]).tzinfo is not None


def test_resolved_fields_from_strings():
    alert = make_alert(
        id="11111111-1111-1111-1111-111111111111", user_id="22222222-2222-2222-2222-222222222222",
        triggered_at="2026-09-26T22:05:00+00:00", resolved_at="2026-09-26T22:06:00+00:00",
        resolution="cancelled", resolution_method="cancelword", confidence_breakdown=json.dumps(BREAKDOWN),
        location_lat=None, location_lng=None, is_test=True,
    )
    fields = build_fields(alert, "resolved")
    assert fields["alert_event_id"] == "11111111-1111-1111-1111-111111111111"
    assert fields["resolution"] == "cancelled"
    assert fields["resolution_method"] == "cancelword"
    assert fields["resolved_at"] == "2026-09-26T22:06:00+00:00"
    assert json.loads(fields["confidence_breakdown"]) == BREAKDOWN
    assert fields["location_lat"] == fields["location_lng"] == ""
    assert fields["is_test"] == "true"


def test_missing_breakdown_is_empty_json_object():
    assert build_fields(make_alert(confidence_breakdown=None), "triggered")["confidence_breakdown"] == "{}"


# ── publish_alert_event (real Redis, unique stream) ──────────────────────────

def test_publish_writes_exact_field_set(stream):
    name, r = stream
    alert = make_alert()
    stream_id = publish_alert_event(alert, "triggered")
    assert stream_id
    entries = r.xrange(name)
    assert len(entries) == 1
    entry_id, fields = entries[0]
    assert entry_id == stream_id
    assert set(fields) == FIELDS
    assert fields == {**build_fields(alert, "triggered"), "published_at": fields["published_at"]}


def test_throwaway_consumer_prints_published_message(stream):
    name, _ = stream
    alert = make_alert(is_test=True)
    stream_id = publish_alert_event(alert, "triggered")
    assert stream_id
    proc = subprocess.run(
        [sys.executable, str(CONSUMER), "--stream", name, "--start", "0", "--count", "1", "--timeout", "10"],
        capture_output=True, text=True, timeout=30, cwd=REPO_ROOT,
    )
    assert proc.returncode == 0, proc.stderr
    lines = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
    assert len(lines) == 1
    assert lines[0]["id"] == stream_id
    assert set(lines[0]["fields"]) == FIELDS
    assert lines[0]["fields"]["alert_event_id"] == str(alert["id"])
    assert lines[0]["fields"]["is_test"] == "true"


def test_throwaway_consumer_times_out_on_empty_stream(stream):
    name, _ = stream
    proc = subprocess.run(
        [sys.executable, str(CONSUMER), "--stream", name, "--start", "0", "--count", "1", "--timeout", "1"],
        capture_output=True, text=True, timeout=30, cwd=REPO_ROOT,
    )
    assert proc.returncode == 1, proc.stderr
    assert proc.stdout.strip() == ""


def test_returns_none_when_redis_unreachable(monkeypatch):
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()  # nothing listens on this port now
    monkeypatch.setenv("ALERT_QUEUE_URL", f"redis://127.0.0.1:{port}/0")
    monkeypatch.setenv("ALERT_QUEUE_STREAM", f"silentsignal:test:{uuid.uuid4()}")
    started = time.monotonic()
    assert publish_alert_event(make_alert(), "triggered") is None
    assert time.monotonic() - started < 5


@pytest.mark.parametrize("alert,event_type", [(make_alert(), "exploded"), (None, "triggered")])
def test_bad_input_returns_none(stream, alert, event_type):
    name, r = stream
    assert publish_alert_event(alert, event_type) is None
    assert r.xlen(name) == 0
