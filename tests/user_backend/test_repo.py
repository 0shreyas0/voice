"""Repository helpers consumed by AGENT-DETECTION's calling layer (CONTRACTS §3)."""
import uuid
from datetime import datetime, timezone

from user_backend import repo

from .conftest import unique_phone


def test_get_user(user):
    row = repo.get_user(user["id"])
    assert str(row["id"]) == user["id"] and row["email"] == user["email"] and row["name"] == "Test User"
    assert "password_hash" not in row
    assert repo.get_user(uuid.uuid4()) is None


def test_contacts_scoped(user, make_user):
    contact = repo.create_contact(user["id"], "Priya", unique_phone(), "primary", 0)
    assert repo.list_contacts(user["id"]) == [contact]
    assert repo.get_contact(user["id"], contact["id"]) == contact
    assert repo.get_contact(make_user()["id"], contact["id"]) is None


def test_create_and_get_alert_event(user, make_user):
    ts = datetime(2026, 9, 26, 16, 12, tzinfo=timezone.utc)
    alert = repo.create_alert_event(
        user["id"], triggered_at=ts, confidence_breakdown={"codeword_used": True}, location_lat=1.0, location_lng=2.0
    )
    assert isinstance(alert["id"], uuid.UUID) and str(alert["user_id"]) == user["id"]
    assert alert["triggered_at"] == ts and alert["confidence_breakdown"] == {"codeword_used": True}
    assert alert["is_test"] is False

    assert repo.get_alert_event(alert["id"])["id"] == alert["id"]
    assert repo.get_alert_event(str(alert["id"]), user_id=user["id"])["id"] == alert["id"]
    assert repo.get_alert_event(alert["id"], user_id=make_user()["id"]) is None
    assert repo.get_alert_event(uuid.uuid4()) is None


def test_resolve_alert_event_is_atomic(user):
    alert = repo.create_alert_event(user["id"])
    resolved = repo.resolve_alert_event(alert["id"], "cancelled", "cancelword")
    assert resolved["resolution"] == "cancelled" and resolved["resolution_method"] == "cancelword"
    assert resolved["resolved_at"] is not None
    assert repo.resolve_alert_event(alert["id"], "confirmed") is None  # already resolved
    assert repo.get_alert_event(alert["id"])["resolution"] == "cancelled"


def test_mark_queue_published_and_set_summary(user):
    alert = repo.create_alert_event(user["id"])
    assert repo.mark_queue_published(alert["id"])["queue_published_at"] is not None
    assert repo.set_summary(alert["id"], "Summary.")["summary_text"] == "Summary."
    assert repo.set_summary(uuid.uuid4(), "x") is None


def test_dispatch_helpers(user):
    contact = repo.create_contact(user["id"], "Priya", unique_phone(), "primary", 0)
    alert = repo.create_alert_event(user["id"])
    d = repo.create_dispatch(alert["id"], contact["id"], "Alert text", "sms", True, "unknown")
    assert d["alert_event_id"] == alert["id"] and d["used_fallback_template"] is True

    listed = repo.list_dispatches(alert["id"])
    assert len(listed) == 1 and listed[0]["id"] == d["id"] and listed[0]["contact_name"] == "Priya"


def test_alert_public_matches_api_shape(user):
    alert = repo.create_alert_event(user["id"])
    public = repo.alert_public(alert)
    assert "user_id" not in public and set(public) == set(repo.ALERT_FIELDS)
