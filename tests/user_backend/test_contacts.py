"""B.4 — trusted contacts CRUD + ownership scoping."""
import uuid

from user_backend import repo

from .conftest import unique_phone

CONTACT_KEYS = {"id", "name", "phone", "role", "priority_order", "is_verified", "verified_at", "created_at", "otp_sent", "debug_otp"}


def add(client, user, **fields):
    body = {"name": "Priya", "phone": unique_phone(), **fields}
    return client.post("/api/contacts", headers=user["headers"], json=body)


def test_add_list_delete(client, user):
    r = add(client, user, name="Priya", phone="+1 (555) 555-0100", role="primary")
    assert r.status_code == 201
    contact = r.json()
    assert set(contact) == CONTACT_KEYS
    assert contact["phone"] == "+15555550100"  # stored normalized
    assert contact["role"] == "primary" and contact["priority_order"] == 0

    listed = client.get("/api/contacts", headers=user["headers"]).json()
    assert [c["id"] for c in listed] == [contact["id"]]

    assert client.delete(f"/api/contacts/{contact['id']}", headers=user["headers"]).status_code == 204
    assert client.get("/api/contacts", headers=user["headers"]).json() == []


def test_defaults_and_ordering(client, user):
    later = add(client, user, name="Later", priority_order=2).json()
    first = add(client, user, name="First", priority_order=0).json()
    second = add(client, user, name="Second", priority_order=0).json()
    assert later["role"] == "other"
    names = [c["name"] for c in client.get("/api/contacts", headers=user["headers"]).json()]
    assert names == ["First", "Second", "Later"]  # priority_order, then created_at
    assert first["id"] != second["id"]


def test_redact_phone(client, user):
    add(client, user, phone="+15555551234")
    listed = client.get("/api/contacts", headers=user["headers"], params={"redact_phone": "true"}).json()
    assert listed[0]["phone"] == "***1234"
    assert client.get("/api/contacts", headers=user["headers"]).json()[0]["phone"] == "+15555551234"


def test_duplicate_phone_for_same_user_409(client, user, make_user):
    assert add(client, user, phone="+15555550111").status_code == 201
    assert add(client, user, phone="+1 555-555-0111").status_code == 409  # same number, different formatting
    # A different user may use the same number.
    assert add(client, make_user(), phone="+15555550111").status_code == 201


def test_validation_422(client, user):
    assert add(client, user, phone="12345").status_code == 422
    assert add(client, user, phone="+1555abc0100").status_code == 422
    assert add(client, user, phone="+1234567890123456").status_code == 422
    assert add(client, user, role="boss").status_code == 422
    assert add(client, user, name="   ").status_code == 422


def test_user_a_cannot_delete_user_b_contact(client, make_user):
    """Ownership scoping (explicit test required by MASTER_PROMPT §4 Phase B.3)."""
    user_a, user_b = make_user("A"), make_user("B")
    b_contact = add(client, user_b, name="B's contact").json()

    r = client.delete(f"/api/contacts/{b_contact['id']}", headers=user_a["headers"])
    assert r.status_code == 404  # indistinguishable from a missing contact

    assert [c["id"] for c in client.get("/api/contacts", headers=user_b["headers"]).json()] == [b_contact["id"]]
    assert client.get("/api/contacts", headers=user_a["headers"]).json() == []


def test_delete_missing_contact_404(client, user):
    assert client.delete(f"/api/contacts/{uuid.uuid4()}", headers=user["headers"]).status_code == 404


def test_delete_contact_that_has_a_dispatch_keeps_history(client, user):
    contact = add(client, user, name="Ravi").json()
    alert = repo.create_alert_event(user["id"])
    dispatch = repo.create_dispatch(alert["id"], contact["id"], "msg", "sms", True, "sent")

    assert client.delete(f"/api/contacts/{contact['id']}", headers=user["headers"]).status_code == 204

    detail = client.get(f"/api/alerts/{alert['id']}", headers=user["headers"]).json()
    assert len(detail["dispatches"]) == 1
    kept = detail["dispatches"][0]
    assert kept["id"] == str(dispatch["id"])
    assert kept["contact_id"] is None and kept["contact_name"] is None
    assert kept["message_sent"] == "msg"
 
 
def test_contact_otp_verification_flow(client, user):
    r = add(client, user, name="Verified Contact", phone="+1 (555) 555-0199")
    assert r.status_code == 201
    contact = r.json()
    assert contact["is_verified"] is False
    assert contact["otp_sent"] is True

    # Bad OTP -> 400
    bad_res = client.post(f"/api/contacts/{contact['id']}/verify-otp", headers=user["headers"], json={"otp": "000000"})
    assert bad_res.status_code == 400

    # Resend OTP
    resend = client.post(f"/api/contacts/{contact['id']}/send-otp", headers=user["headers"]).json()
    assert resend["otp_sent"] is True

    # Get OTP from Redis
    from user_backend.db.database import get_redis
    otp = get_redis().get(f"ss:contact_otp:{contact['id']}")
    assert otp is not None

    # Correct OTP -> 200 and verified
    good_res = client.post(f"/api/contacts/{contact['id']}/verify-otp", headers=user["headers"], json={"otp": otp})
    assert good_res.status_code == 200
    verified_data = good_res.json()
    assert verified_data["verified"] is True
    assert verified_data["contact"]["is_verified"] is True
    assert verified_data["contact"]["verified_at"] is not None
