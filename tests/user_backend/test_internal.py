"""Internal endpoints (X-Internal-Key) used by the Liaison and Incident Review agents."""
import uuid

from user_backend import repo

from .conftest import unique_phone


def test_wrong_or_missing_key_401(client, user):
    alert = repo.create_alert_event(user["id"])
    paths = [
        ("get", f"/api/internal/alerts/{alert['id']}/context", None),
        ("put", f"/api/internal/alerts/{alert['id']}/summary", {"summary_text": "x"}),
    ]
    for method, path, body in paths:
        kwargs = {"json": body} if body else {}
        assert client.request(method, path, **kwargs).status_code == 401
        assert client.request(method, path, headers={"X-Internal-Key": "wrong"}, **kwargs).status_code == 401
        assert client.request(method, path, headers=user["headers"], **kwargs).status_code == 401  # user token isn't enough
    assert repo.get_alert_event(alert["id"])["summary_text"] is None


def test_alert_context(client, user, internal_headers):
    contact = client.post("/api/contacts", headers=user["headers"], json={"name": "Priya", "phone": unique_phone(), "role": "primary"}).json()
    alert = repo.create_alert_event(user["id"], location_lat=12.97, location_lng=77.59, confidence_breakdown={"stress": 0.9})
    repo.create_dispatch(alert["id"], contact["id"], "hello", "sms", True, "unknown")

    r = client.get(f"/api/internal/alerts/{alert['id']}/context", headers=internal_headers)
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"alert", "user", "contacts", "location_link"}
    assert body["alert"]["id"] == str(alert["id"]) and body["alert"]["confidence_breakdown"] == {"stress": 0.9}
    assert body["alert"]["dispatches"][0]["contact_name"] == "Priya"
    assert "user_id" not in body["alert"]
    assert body["user"] == {"id": user["id"], "name": "Test User", "email": user["email"]}
    assert [c["id"] for c in body["contacts"]] == [contact["id"]]
    assert body["contacts"][0]["phone"] == contact["phone"]
    assert body["location_link"] == "https://maps.google.com/?q=12.97,77.59"


def test_alert_context_without_location(client, user, internal_headers):
    alert = repo.create_alert_event(user["id"])
    body = client.get(f"/api/internal/alerts/{alert['id']}/context", headers=internal_headers).json()
    assert body["location_link"] == "location unavailable"
    assert body["contacts"] == [] and body["alert"]["dispatches"] == []


def test_set_summary(client, user, internal_headers):
    alert = repo.create_alert_event(user["id"])
    r = client.put(f"/api/internal/alerts/{alert['id']}/summary", headers=internal_headers, json={"summary_text": "It was cancelled."})
    assert r.status_code == 200
    assert r.json()["id"] == str(alert["id"]) and r.json()["summary_text"] == "It was cancelled."
    assert "user_id" not in r.json()
    user_view = client.get(f"/api/alerts/{alert['id']}", headers=user["headers"]).json()
    assert user_view["summary_text"] == "It was cancelled."


def test_internal_404s(client, internal_headers):
    missing = uuid.uuid4()
    assert client.get(f"/api/internal/alerts/{missing}/context", headers=internal_headers).status_code == 404
    assert client.put(f"/api/internal/alerts/{missing}/summary", headers=internal_headers, json={"summary_text": "x"}).status_code == 404
