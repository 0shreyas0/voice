"""B.9 — GET /api/status reads detection state from Redis (keys written by AGENT-DETECTION)."""
import json

import pytest

from user_backend.db.database import get_redis


@pytest.fixture
def redis_keys(user):
    uid = user["id"]
    keys = {
        "protection": f"ss:protection:{uid}",
        "pending": f"ss:pending_alert:{uid}",
        "active": f"ss:active_alert:{uid}",
    }
    yield keys
    get_redis().delete(*keys.values())


def test_idle_status(client, user):
    r = client.get("/api/status", headers=user["headers"])
    assert r.status_code == 200
    assert r.json() == {
        "protection_active": False,
        "protection_started_at": None,
        "sensitivity_level": "medium",
        "pending_alert": None,
        "active_alert_id": None,
    }


def test_status_reflects_redis_state(client, user, redis_keys):
    r = get_redis()
    r.set(redis_keys["protection"], json.dumps({"started_at": "2026-09-26T21:40:00+05:30"}))
    r.set(redis_keys["pending"], json.dumps({"alert_event_id": "a1", "dispatch_at": "2026-09-26T21:42:30+05:30"}), ex=90)
    r.set(redis_keys["active"], "a0", ex=3600)
    client.put("/api/config/sensitivity", headers=user["headers"], json={"level": "high"})

    assert client.get("/api/status", headers=user["headers"]).json() == {
        "protection_active": True,
        "protection_started_at": "2026-09-26T21:40:00+05:30",
        "sensitivity_level": "high",
        "pending_alert": {"alert_event_id": "a1", "dispatch_at": "2026-09-26T21:42:30+05:30"},
        "active_alert_id": "a0",
    }


def test_status_is_per_user(client, user, make_user, redis_keys):
    get_redis().set(redis_keys["protection"], json.dumps({"started_at": "2026-09-26T21:40:00+05:30"}))
    other = make_user()
    assert client.get("/api/status", headers=other["headers"]).json()["protection_active"] is False


def test_status_requires_auth(client):
    assert client.get("/api/status").status_code == 401
