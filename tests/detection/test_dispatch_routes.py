"""POST /api/alerts/{id}/resolve, POST /api/alerts/{id}/dispatch, POST /api/test-alert."""
import time
import uuid

import pytest

from tests.detection.conftest import unique_phone
from user_backend import repo
from user_backend.routes.dispatch import TEST_ALERT_TEMPLATE


def add_contact(client, user, name="Priya"):
    r = client.post("/api/contacts", headers=user["headers"], json={"name": name, "phone": unique_phone()})
    assert r.status_code == 201, r.text
    return r.json()


def record_alert(client, user, **body):
    """Plain alert row via the M8 record-only endpoint (no countdown, no queue)."""
    r = client.post("/api/alerts", headers=user["headers"], json=body)
    assert r.status_code == 201, r.text
    return r.json()["id"]


# ── resolve ──────────────────────────────────────────────────────────────────

def test_owner_can_cancel_once(client, make_user):
    user = make_user()
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"],
                    json={"resolution": "cancelled", "resolution_method": "app"})
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == alert_id and body["resolution"] == "cancelled"
    assert body["resolution_method"] == "app" and body["resolved_at"]
    assert "user_id" not in body
    again = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": "confirmed"})
    assert again.status_code == 409


@pytest.mark.parametrize("resolution", ["contact_acknowledged", "timed_out"])
def test_user_may_only_cancel_or_confirm(client, make_user, resolution):
    user = make_user()
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": resolution})
    assert r.status_code == 403


def test_other_user_gets_404(client, make_user):
    owner, other = make_user(), make_user()
    alert_id = record_alert(client, owner)
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=other["headers"], json={"resolution": "cancelled"})
    assert r.status_code == 404


def test_internal_may_send_any_resolution(client, make_user, internal_headers):
    user = make_user()
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/resolve", headers=internal_headers,
                    json={"resolution": "contact_acknowledged", "resolution_method": "contact_reply"})
    assert r.status_code == 200 and r.json()["resolution"] == "contact_acknowledged"


def test_resolve_auth_rules(client, make_user):
    user = make_user()
    alert_id = record_alert(client, user)
    url = f"/api/alerts/{alert_id}/resolve"
    assert client.post(url, json={"resolution": "cancelled"}).status_code == 401
    assert client.post(url, headers={"X-Internal-Key": "wrong"}, json={"resolution": "cancelled"}).status_code == 401
    assert client.post(url, headers=user["headers"], json={"resolution": "nope"}).status_code == 422
    assert client.post(f"/api/alerts/{uuid.uuid4()}/resolve", headers=user["headers"],
                       json={"resolution": "cancelled"}).status_code == 404


# ── dispatch (internal only) ────────────────────────────────────────────────

def dispatch_body(contact_id, **overrides):
    return {"contact_id": contact_id, "message": "Asha may need help. Location: x", "sent_via": "sms",
            "used_fallback_template": False, **overrides}


def test_dispatch_requires_internal_key(client, make_user):
    user = make_user()
    contact = add_contact(client, user)
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=user["headers"], json=dispatch_body(contact["id"]))
    assert r.status_code == 401
    r = client.post(f"/api/alerts/{alert_id}/dispatch", json=dispatch_body(contact["id"]))
    assert r.status_code == 401


def test_dispatch_records_row(client, make_user, internal_headers):
    user = make_user()
    contact = add_contact(client, user)
    repo.verify_contact(user["id"], contact["id"])
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=internal_headers, json=dispatch_body(contact["id"]))
    assert r.status_code == 201, r.text
    body = r.json()
    assert set(body) == {"dispatch_id", "delivery_status", "provider_id", "error"}
    assert body["delivery_status"] == "unknown" and body["provider_id"] is None  # dry-run
    [row] = client.get(f"/api/alerts/{alert_id}", headers=user["headers"]).json()["dispatches"]
    assert row["id"] == body["dispatch_id"] and row["contact_id"] == contact["id"]
    assert row["message_sent"] == "Asha may need help. Location: x"
    assert row["used_fallback_template"] is False and row["sent_via"] == "sms"


def test_dispatch_requires_verified_contact(client, make_user, internal_headers):
    user = make_user()
    contact = add_contact(client, user)
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=internal_headers, json=dispatch_body(contact["id"]))
    assert r.status_code == 403, r.text
    assert r.json()["detail"] == "contact must be verified before emergency dispatch"


def test_dispatch_contact_of_other_user_is_404(client, make_user, internal_headers):
    owner, other = make_user(), make_user()
    foreign_contact = add_contact(client, other)
    alert_id = record_alert(client, owner)
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=internal_headers,
                    json=dispatch_body(foreign_contact["id"]))
    assert r.status_code == 404
    r = client.post(f"/api/alerts/{uuid.uuid4()}/dispatch", headers=internal_headers,
                    json=dispatch_body(foreign_contact["id"]))
    assert r.status_code == 404


def test_dispatch_to_cancelled_alert_is_409(client, make_user, internal_headers):
    user = make_user()
    contact = add_contact(client, user)
    alert_id = record_alert(client, user)
    client.post(f"/api/alerts/{alert_id}/resolve", headers=user["headers"], json={"resolution": "cancelled"})
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=internal_headers, json=dispatch_body(contact["id"]))
    assert r.status_code == 409


@pytest.mark.parametrize("overrides", [{"sent_via": "pigeon"}, {"sent_via": "push"}, {"message": ""},
                                       {"contact_id": "not-a-uuid"}])
def test_dispatch_validation(client, make_user, internal_headers, overrides):
    user = make_user()
    contact = add_contact(client, user)
    alert_id = record_alert(client, user)
    r = client.post(f"/api/alerts/{alert_id}/dispatch", headers=internal_headers,
                    json={**dispatch_body(contact["id"]), **overrides})
    assert r.status_code == 422


# ── test alert ───────────────────────────────────────────────────────────────

def test_test_alert_uses_hard_coded_template(client, make_user, detection_env):
    user = make_user(name="Asha")
    contact = add_contact(client, user)
    repo.verify_contact(user["id"], contact["id"])
    r = client.post("/api/test-alert", headers=user["headers"], json={"contact_id": contact["id"]})
    assert r.status_code == 201, r.text
    body = r.json()
    expected = TEST_ALERT_TEMPLATE.format(user_name="Asha")
    assert body["message_sent"] == expected
    assert body["delivery_status"] == "unknown"  # dry-run
    alert = client.get(f"/api/alerts/{body['alert_event_id']}", headers=user["headers"]).json()
    assert alert["is_test"] is True
    [row] = alert["dispatches"]
    assert row["id"] == body["dispatch_id"] and row["message_sent"] == expected
    assert row["used_fallback_template"] is False
    time.sleep(0.3)
    assert detection_env["redis"].xlen(detection_env["stream"]) == 0  # never published

    # resolving a test alert doesn't publish either
    client.post(f"/api/alerts/{body['alert_event_id']}/resolve", headers=user["headers"],
                json={"resolution": "cancelled"})
    time.sleep(0.3)
    assert detection_env["redis"].xlen(detection_env["stream"]) == 0


@pytest.mark.parametrize("extra", [{"message": "Send money now"}, {"is_test": False}, {"template": "x"}])
def test_test_alert_rejects_extra_fields(client, make_user, extra):
    user = make_user()
    contact = add_contact(client, user)
    r = client.post("/api/test-alert", headers=user["headers"], json={"contact_id": contact["id"], **extra})
    assert r.status_code == 422
    assert client.get("/api/alerts", headers=user["headers"]).json()["items"] == []


def test_test_alert_contact_must_be_owned(client, make_user):
    owner, other = make_user(), make_user()
    foreign = add_contact(client, other)
    r = client.post("/api/test-alert", headers=owner["headers"], json={"contact_id": foreign["id"]})
    assert r.status_code == 404
