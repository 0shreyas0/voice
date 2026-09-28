from user_backend import repo
from user_backend.services import alert_trigger
from user_backend.services.fusion_engine import fuse

from tests.detection.conftest import unique_phone, wait_for


def beacon_result():
    result = fuse({"manual_trigger": True}, "medium")
    result["confidence_breakdown"]["source"] = "beacon_link"
    return result


def test_unverified_contacts_get_no_emergency_sms(client, protected_user):
    r = client.post("/api/contacts", headers=protected_user["headers"],
                    json={"name": "Unverified", "phone": unique_phone(), "role": "other"})
    assert r.status_code == 201
    unverified_id = r.json()["id"]
    started = alert_trigger.handle_trigger(protected_user["id"], fuse({"manual_trigger": True}, "medium"))
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "confirmed")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert unverified_id not in {str(d["contact_id"]) for d in rows}


def test_beacon_alert_skips_liaison_and_review(protected_user, monkeypatch):
    monkeypatch.setenv("LIAISON_ENABLED", "true")
    monkeypatch.setenv("REVIEW_ENABLED", "true")
    calls = []
    monkeypatch.setattr(alert_trigger, "_run_liaison", lambda alert_id: calls.append(("liaison", alert_id)))
    monkeypatch.setattr(alert_trigger, "_review", lambda alert_id: calls.append(("review", alert_id)))
    started = alert_trigger.handle_trigger(protected_user["id"], beacon_result(), (19.0, 72.8))
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert calls == []
    assert all(d["used_fallback_template"] for d in rows)


def test_beacon_test_alert_uses_test_template_and_is_published(protected_user, detection_env):
    started = alert_trigger.handle_trigger(protected_user["id"], beacon_result(), (19.0, 72.8), is_test=True)
    alert_id = started["alert_event_id"]
    assert repo.get_alert_event(alert_id)["is_test"] is True
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["message_sent"].startswith("[TEST] Beacon Link demo from") for d in rows)
    alert_trigger._publish_queue.join()
    events = detection_env["redis"].xrange(detection_env["stream"])
    kinds = {f["event_type"] for _id, f in events if f["alert_event_id"] == str(alert_id)}
    assert kinds == {"triggered", "resolved"}


def test_plain_test_alert_is_never_published(protected_user, detection_env):
    started = alert_trigger.handle_trigger(protected_user["id"], fuse({"manual_trigger": True}, "medium"), is_test=True)
    alert_id = started["alert_event_id"]
    alert_trigger.resolve(alert_id, "cancelled")
    alert_trigger._publish_queue.join()
    events = detection_env["redis"].xrange(detection_env["stream"])
    assert not [f for _id, f in events if f["alert_event_id"] == str(alert_id)]
