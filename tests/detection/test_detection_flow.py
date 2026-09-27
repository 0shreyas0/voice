"""Calling layer end to end: evaluate -> alert row -> countdown -> dispatch / cancel, queue, agent hooks."""
import sys
import time
import types

import pytest

from tests.detection.conftest import CANCELWORD, CODEWORD, wait_for
from tests.detection.test_audio_features import FRAME_MS, agitated_speech, breathing, calm_speech
from user_backend import repo
from user_backend.services import alert_trigger
from user_backend.services.fusion_engine import fuse
from user_backend.services.sms_dispatch import location_link, render_fallback

LAT, LNG = 42.3398, -71.0892


def evaluate(client, user, **body):
    return client.post("/api/detection/evaluate", headers=user["headers"], json=body)


def trigger(client, user, **extra):
    r = evaluate(client, user, transcript=f"hey, is the {CODEWORD} still there?", location_lat=LAT,
                 location_lng=LNG, **extra)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["trigger"] is True and body["alert_event_id"], body
    return body


def detail(client, user, alert_id):
    r = client.get(f"/api/alerts/{alert_id}", headers=user["headers"])
    assert r.status_code == 200, r.text
    return r.json()


def status(client, user):
    return client.get("/api/status", headers=user["headers"]).json()


def queue_events(env, alert_id):
    return [f["event_type"] for _, f in env["redis"].xrange(env["stream"]) if f["alert_event_id"] == alert_id]


# ── session ──────────────────────────────────────────────────────────────────

def test_session_start_stop_and_status(client, make_user):
    user = make_user()
    assert status(client, user)["protection_active"] is False

    r = client.post("/api/detection/session/start", headers=user["headers"])
    assert r.status_code == 200
    started = r.json()
    assert started["protection_active"] is True and started["protection_started_at"]
    s = status(client, user)
    assert s["protection_active"] is True and s["protection_started_at"] == started["protection_started_at"]

    again = client.post("/api/detection/session/start", headers=user["headers"]).json()
    assert again["protection_started_at"] == started["protection_started_at"]  # idempotent

    r = client.post("/api/detection/session/stop", headers=user["headers"])
    assert r.status_code == 200 and r.json() == {"protection_active": False}
    assert status(client, user)["protection_active"] is False


def test_session_requires_auth(client):
    assert client.post("/api/detection/session/start").status_code == 401


def test_evaluate_requires_active_session(client, make_user):
    user = make_user()
    r = evaluate(client, user, stress=0.9, breathing=0.9, silence_seconds=30)
    assert r.status_code == 409


# ── trigger → countdown → fallback dispatch ─────────────────────────────────

def test_codeword_trigger_countdown_then_fallback_to_every_contact(client, protected_user, detection_env):
    user = protected_user
    body = trigger(client, user)
    alert_id = body["alert_event_id"]
    assert body["cancel_window_seconds"] == 1.0 and body["dispatch_at"]
    assert body["confidence_breakdown"]["codeword_used"] is True
    assert body["cancelled_alert_id"] is None and body["pending_alert_id"] is None

    s = status(client, user)
    assert s["pending_alert"] == {"alert_event_id": alert_id, "dispatch_at": body["dispatch_at"]}
    assert detail(client, user, alert_id)["dispatches"] == []  # nothing sent during the cancel window

    dispatches = wait_for(lambda: len(d := detail(client, user, alert_id)["dispatches"]) == 2 and d)
    alert = repo.get_alert_event(alert_id)
    expected = render_fallback(user["name"], alert["triggered_at"], location_link(LAT, LNG))
    assert {d["contact_id"] for d in dispatches} == {c["id"] for c in user["contacts"]}
    for d in dispatches:
        assert d["message_sent"] == expected
        assert user["name"] in d["message_sent"] and location_link(LAT, LNG) in d["message_sent"]
        assert d["used_fallback_template"] is True
        assert d["sent_via"] == "sms"
        assert d["delivery_status"] == "unknown"  # dry-run SMS (no Twilio credentials)

    s = wait_for(lambda: (s := status(client, user))["active_alert_id"] == alert_id and s)
    assert s["pending_alert"] is None

    # queue: triggered event published off the request path, and recorded on the row
    wait_for(lambda: queue_events(detection_env, alert_id) == ["triggered"])
    assert wait_for(lambda: repo.get_alert_event(alert_id)["queue_published_at"])

    # while active, another trigger does not create a second alert
    again = evaluate(client, user, transcript=CODEWORD).json()
    assert again["trigger"] is True and again["alert_event_id"] is None and again["pending_alert_id"] == alert_id

    # user resolves it afterwards: active key cleared, resolved event queued
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": "cancelled"})
    assert r.status_code == 200
    assert status(client, user)["active_alert_id"] is None
    wait_for(lambda: queue_events(detection_env, alert_id) == ["triggered", "resolved"])


def test_cancel_word_during_window_cancels_without_dispatch(client, protected_user, detection_env, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "1.5")
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]

    r = evaluate(client, user, transcript=f"oh sorry, {CANCELWORD.upper()}!")
    assert r.status_code == 200
    body = r.json()
    assert body["trigger"] is False and body["cancelled_alert_id"] == alert_id

    time.sleep(2.0)  # past the countdown
    d = detail(client, user, alert_id)
    assert d["resolution"] == "cancelled" and d["resolution_method"] == "cancelword"
    assert d["dispatches"] == []
    s = status(client, user)
    assert s["pending_alert"] is None and s["active_alert_id"] is None
    wait_for(lambda: queue_events(detection_env, alert_id) == ["triggered", "resolved"])


def test_queue_events_stay_in_order_when_resolved_immediately(make_user, detection_env, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = make_user()
    ids = []
    for _ in range(5):
        alert_id = alert_trigger.handle_trigger(user["id"], fuse({"codeword_used": True}, "medium"))["alert_event_id"]
        alert_trigger.resolve(alert_id, "cancelled", "app")
        ids.append(alert_id)
    alert_trigger._publish_queue.join()
    events = [(f["alert_event_id"], f["event_type"]) for _, f in detection_env["redis"].xrange(detection_env["stream"])]
    assert events == [(i, t) for i in ids for t in ("triggered", "resolved")]


def test_cancel_word_without_pending_alert_does_nothing(client, protected_user):
    body = evaluate(client, protected_user, transcript=CANCELWORD).json()
    assert body["trigger"] is False and body["cancelled_alert_id"] is None


def test_app_cancel_before_expiry_prevents_dispatch(client, protected_user, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "1.5")
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"],
                    json={"resolution": "cancelled", "resolution_method": "app"})
    assert r.status_code == 200 and r.json()["resolution"] == "cancelled"
    time.sleep(2.0)
    assert detail(client, user, alert_id)["dispatches"] == []
    assert status(client, user)["pending_alert"] is None


def test_confirm_during_window_dispatches_immediately(client, protected_user, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]
    started = time.monotonic()
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": "confirmed"})
    assert r.status_code == 200
    dispatches = wait_for(lambda: len(d := detail(client, user, alert_id)["dispatches"]) == 2 and d)
    assert time.monotonic() - started < 10  # did not wait for the 30 s countdown
    assert all(d["used_fallback_template"] for d in dispatches)
    s = wait_for(lambda: (s := status(client, user))["pending_alert"] is None and s)
    assert s["active_alert_id"] is None  # already resolved, so not left "active"


def test_manual_trigger_then_confirm_dispatches_immediately(client, protected_user, monkeypatch):
    # The app's press & hold control: evaluate(manual_trigger) -> fusion trigger -> confirm -> dispatch now.
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = protected_user
    r = evaluate(client, user, manual_trigger=True, location_lat=LAT, location_lng=LNG)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["trigger"] is True and body["alert_event_id"]
    b = body["confidence_breakdown"]
    assert b["reason"] == "manual" and b["manual_trigger"] is True and b["codeword_used"] is False
    started = time.monotonic()
    r = client.post(f"/api/alerts/{body['alert_event_id']}/resolve", headers=user["headers"],
                    json={"resolution": "confirmed"})
    assert r.status_code == 200
    dispatches = wait_for(lambda: len(d := detail(client, user, body["alert_event_id"])["dispatches"]) == 2 and d)
    assert time.monotonic() - started < 10  # did not wait for the 30 s countdown
    assert all(location_link(LAT, LNG) in d["message_sent"] for d in dispatches)


def test_manual_trigger_requires_active_session(client, make_user):
    assert evaluate(client, make_user(), manual_trigger=True).status_code == 409


def test_duplicate_trigger_while_pending_returns_existing(client, protected_user, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = protected_user
    first = trigger(client, user)["alert_event_id"]
    second = evaluate(client, user, stress=0.9, breathing=0.9, silence_seconds=30).json()
    assert second["trigger"] is True
    assert second["alert_event_id"] is None and second["pending_alert_id"] == first
    items = client.get("/api/alerts", headers=user["headers"]).json()["items"]
    assert [a["id"] for a in items] == [first]


def test_calm_signals_do_not_trigger(client, protected_user):
    user = protected_user
    body = evaluate(client, user, stress=0.1, breathing=0.1, silence_seconds=1, transcript="all good, see you").json()
    assert body["trigger"] is False and body["alert_event_id"] is None and body["pending_alert_id"] is None
    assert body["confidence_breakdown"]["reason"] == "insufficient_indicators"
    assert client.get("/api/alerts", headers=user["headers"]).json()["items"] == []


def test_single_strong_signal_does_not_trigger(client, protected_user):
    body = evaluate(client, protected_user, stress=1.0).json()
    assert body["trigger"] is False


def test_amplitude_envelope_features_and_explicit_fields_win(client, protected_user, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = protected_user

    # explicit stress overrides the calm envelope's stress; breathing still comes from the envelope
    body = evaluate(client, user, amplitude_db=calm_speech(10), frame_ms=FRAME_MS, stress=0.95).json()
    assert body["confidence_breakdown"]["stress"] == 0.95
    assert body["confidence_breakdown"]["breathing"] == 0.0
    assert body["trigger"] is False

    # agitated speech then silence with irregular breathing -> multi-signal trigger from the envelope alone
    envelope = agitated_speech(10) + breathing([8, 30, 12, 45, 6, 25, 10])
    body = evaluate(client, user, amplitude_db=envelope, frame_ms=FRAME_MS).json()
    assert body["trigger"] is True and body["alert_event_id"]
    assert set(body["confidence_breakdown"]["indicators"]) == {"stress", "breathing", "silence"}
    assert body["confidence_breakdown"]["codeword_used"] is False


def test_amplitude_without_frame_ms_is_422(client, protected_user):
    assert evaluate(client, protected_user, amplitude_db=[-30.0] * 10).status_code == 422


def test_sensitivity_changes_outcome(client, protected_user, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    user = protected_user
    borderline = {"stress": 0.8, "breathing": 0.7, "silence_seconds": 8}
    client.put("/api/config/sensitivity", headers=user["headers"], json={"level": "low"})
    assert evaluate(client, user, **borderline).json()["trigger"] is False
    client.put("/api/config/sensitivity", headers=user["headers"], json={"level": "medium"})
    assert evaluate(client, user, **borderline).json()["trigger"] is True


# ── agent hooks ──────────────────────────────────────────────────────────────

def fake_module(name, **attrs):
    module = types.ModuleType(name)
    module.__dict__.update(attrs)
    return module


def by_contact(dispatches):
    grouped = {}
    for d in dispatches:
        grouped.setdefault(d["contact_id"], []).append(d)
    return grouped


def test_liaison_partial_failure_rest_get_fallback(client, protected_user, monkeypatch):
    monkeypatch.setenv("LIAISON_ENABLED", "true")
    user = protected_user
    calls = []

    def run_liaison(alert_id):
        calls.append(alert_id)
        alert = repo.get_alert_event(alert_id)
        first = repo.list_contacts(alert["user_id"])[0]
        alert_trigger.dispatch_to_contact(alert, first, "Tailored LLM message", used_fallback_template=False)
        raise RuntimeError("LLM exploded mid-run")

    monkeypatch.setitem(sys.modules, "agents.liaison_agent", fake_module("agents.liaison_agent", run_liaison=run_liaison))
    alert_id = trigger(client, user)["alert_event_id"]
    dispatches = wait_for(lambda: len(d := detail(client, user, alert_id)["dispatches"]) == 2 and d)
    assert calls == [alert_id]
    grouped = by_contact(dispatches)
    first, second = (c["id"] for c in user["contacts"])
    assert [(d["message_sent"], d["used_fallback_template"]) for d in grouped[first]] == [("Tailored LLM message", False)]
    assert len(grouped[second]) == 1 and grouped[second][0]["used_fallback_template"] is True
    time.sleep(0.3)
    assert len(detail(client, user, alert_id)["dispatches"]) == 2  # exactly one per contact


def test_liaison_import_error_falls_back_for_all(client, protected_user, monkeypatch):
    monkeypatch.setenv("LIAISON_ENABLED", "true")
    monkeypatch.setitem(sys.modules, "agents.liaison_agent", None)  # import raises ImportError
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]
    dispatches = wait_for(lambda: len(d := detail(client, user, alert_id)["dispatches"]) == 2 and d)
    assert all(d["used_fallback_template"] for d in dispatches)


def test_hung_liaison_hits_deadline_then_fallback(client, protected_user, monkeypatch):
    monkeypatch.setenv("LIAISON_ENABLED", "true")
    monkeypatch.setattr(alert_trigger, "LIAISON_DEADLINE_SECONDS", 0.3)
    monkeypatch.setitem(sys.modules, "agents.liaison_agent",
                        fake_module("agents.liaison_agent", run_liaison=lambda alert_id: time.sleep(3)))
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]
    dispatches = wait_for(lambda: len(d := detail(client, user, alert_id)["dispatches"]) == 2 and d, timeout=2.5)
    assert all(d["used_fallback_template"] for d in dispatches)


@pytest.mark.parametrize("raises", [False, True])
def test_review_agent_runs_after_resolve(client, protected_user, monkeypatch, raises):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "30")
    monkeypatch.setenv("REVIEW_ENABLED", "true")
    calls = []

    def review_alert(alert_id):
        calls.append(alert_id)
        if raises:
            raise RuntimeError("review LLM down")
        return "summary"

    monkeypatch.setitem(sys.modules, "agents.review_agent", fake_module("agents.review_agent", review_alert=review_alert))
    user = protected_user
    alert_id = trigger(client, user)["alert_event_id"]
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": "cancelled"})
    assert r.status_code == 200
    wait_for(lambda: calls == [alert_id])
