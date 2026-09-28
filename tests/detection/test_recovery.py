"""Restart safety: durable pending state, startup recovery, exactly-once dispatch claim.

alert_trigger's Redis is pointed at an isolated DB (fixture `isolated_redis`) so recovery scans
never see or re-arm alerts belonging to other processes sharing the dev Redis.
"""
import json
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from tests.detection.conftest import unique_phone, wait_for
from user_backend import repo
from user_backend.main import app
from user_backend.services import alert_trigger
from user_backend.services.fusion_engine import fuse

FUSION = fuse({"codeword_used": True}, "medium")
LAT, LNG = 42.3398, -71.0892


@pytest.fixture
def user_with_contacts(client, make_user):
    user = make_user()
    user["contact_ids"] = set()
    for name in ("Priya", "Sam"):
        r = client.post("/api/contacts", headers=user["headers"], json={"name": name, "phone": unique_phone()})
        assert r.status_code == 201, r.text
        repo.verify_contact(user["id"], r.json()["id"])
        user["contact_ids"].add(r.json()["id"])
    return user


def start_alert(user) -> str:
    return alert_trigger.handle_trigger(user["id"], FUSION, (LAT, LNG))["alert_event_id"]


def lose_timer(alert_id: str) -> None:
    """Simulate a restart: the in-process countdown disappears, the alert stays unresolved."""
    with alert_trigger._lock:
        timer = alert_trigger._timers.pop(alert_id)
    timer.cancel()


def dispatched_contacts(alert_id):
    return [d["contact_id"] for d in repo.list_dispatches(alert_id)]


# (a) lost timer ─────────────────────────────────────────────────────────────

def test_lost_timer_is_rearmed_and_dispatches_after_window(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "1.5")
    user = user_with_contacts
    alert_id = start_alert(user)
    lose_timer(alert_id)
    assert isolated_redis.ttl(alert_trigger.pending_key(user["id"])) > 3000  # durable pending state

    assert alert_trigger.recover_pending_alerts() == 1
    assert alert_id in alert_trigger._timers
    assert alert_trigger.recover_pending_alerts() == 0  # already armed in this process
    assert repo.list_dispatches(alert_id) == []  # waits out the rest of the cancel window

    rows = wait_for(lambda: len(d := repo.list_dispatches(alert_id)) == 2 and d)
    assert {r["contact_id"] for r in rows} == {uuid.UUID(c) for c in user["contact_ids"]}
    assert all(r["used_fallback_template"] for r in rows)
    wait_for(lambda: isolated_redis.get(alert_trigger.active_key(user["id"])) == alert_id)
    assert isolated_redis.get(alert_trigger.pending_key(user["id"])) is None


# (b) overdue alert ──────────────────────────────────────────────────────────

def test_overdue_alert_dispatches_immediately_on_recovery(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = user_with_contacts
    alert_id = start_alert(user)
    lose_timer(alert_id)
    overdue = (datetime.now(timezone.utc) - timedelta(seconds=5)).isoformat()
    isolated_redis.set(alert_trigger.pending_key(user["id"]),
                       json.dumps({"alert_event_id": alert_id, "dispatch_at": overdue}), ex=3600)

    started = time.monotonic()
    assert alert_trigger.recover_pending_alerts() == 1
    wait_for(lambda: len(dispatched_contacts(alert_id)) == 2)
    assert time.monotonic() - started < 5


# (c) stale keys ─────────────────────────────────────────────────────────────

def test_resolved_alert_key_is_deleted_without_dispatch(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = user_with_contacts
    alert_id = start_alert(user)
    lose_timer(alert_id)
    repo.resolve_alert_event(alert_id, "cancelled", "app")  # resolved, but the key was left behind

    assert alert_trigger.recover_pending_alerts() == 0
    assert isolated_redis.get(alert_trigger.pending_key(user["id"])) is None
    assert alert_id not in alert_trigger._timers
    time.sleep(0.3)
    assert repo.list_dispatches(alert_id) == []


def test_missing_alert_and_malformed_keys_are_deleted(isolated_redis):
    now = datetime.now(timezone.utc).isoformat()
    missing = alert_trigger.pending_key(uuid.uuid4())
    malformed = alert_trigger.pending_key(uuid.uuid4())
    isolated_redis.set(missing, json.dumps({"alert_event_id": str(uuid.uuid4()), "dispatch_at": now}))
    isolated_redis.set(malformed, "not json")
    assert alert_trigger.recover_pending_alerts() == 0
    assert isolated_redis.exists(missing, malformed) == 0


# (d) exactly-once claim ─────────────────────────────────────────────────────

def test_concurrent_expiry_dispatches_exactly_once(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    real_send = alert_trigger.send_sms

    def slow_send(to, message, is_test=False):  # widen the race window
        time.sleep(0.2)
        return real_send(to, message, is_test)

    monkeypatch.setattr(alert_trigger, "send_sms", slow_send)
    user = user_with_contacts
    alert_id = start_alert(user)

    barrier = threading.Barrier(2)

    def expire():
        barrier.wait()
        alert_trigger.on_countdown_expired(alert_id)

    threads = [threading.Thread(target=expire) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(15)
    contacts = dispatched_contacts(alert_id)
    assert sorted(contacts) == sorted(uuid.UUID(c) for c in user["contact_ids"])  # one row per contact
    assert isolated_redis.get(alert_trigger.dispatch_claim_key(alert_id)) == alert_trigger._CLAIM_OWNER


def test_claim_held_elsewhere_skips_dispatch(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = user_with_contacts
    alert_id = start_alert(user)
    isolated_redis.set(alert_trigger.dispatch_claim_key(alert_id), "other-process", ex=60)
    alert_trigger.on_countdown_expired(alert_id)
    assert repo.list_dispatches(alert_id) == []


def test_confirm_path_respects_claim(user_with_contacts, isolated_redis, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = user_with_contacts
    alert_id = start_alert(user)
    isolated_redis.set(alert_trigger.dispatch_claim_key(alert_id), "other-process", ex=60)
    assert alert_trigger.resolve(alert_id, "confirmed") is not None
    time.sleep(0.5)
    assert repo.list_dispatches(alert_id) == []

    # without a competing claim, confirm dispatches immediately
    isolated_redis.delete(alert_trigger.dispatch_claim_key(alert_id))
    other = start_alert(user)
    assert alert_trigger.resolve(other, "confirmed") is not None
    wait_for(lambda: len(dispatched_contacts(other)) == 2)


# (e) startup wiring ─────────────────────────────────────────────────────────

@pytest.mark.parametrize("flag,expected_calls", [("true", 1), ("", 1), ("false", 0)])
def test_startup_runs_recovery_unless_disabled(monkeypatch, flag, expected_calls):
    calls = []
    monkeypatch.setattr(alert_trigger, "recover_pending_alerts", lambda: calls.append(1) or 0)
    monkeypatch.setenv("ALERT_RECOVERY_ON_STARTUP", flag)
    with TestClient(app):
        pass
    assert len(calls) == expected_calls


def test_startup_recovery_failure_does_not_block_startup(monkeypatch):
    def boom():
        raise RuntimeError("redis down")

    monkeypatch.setattr(alert_trigger, "recover_pending_alerts", boom)
    monkeypatch.setenv("ALERT_RECOVERY_ON_STARTUP", "true")
    with TestClient(app) as c:
        assert c.get("/openapi.json").status_code == 200
