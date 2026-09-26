"""B.8 — alert history: create, fetch, paginate (since/before/limit), latest summary."""
import uuid
from datetime import datetime, timedelta, timezone

from user_backend import repo

ALERT_KEYS = {
    "id", "triggered_at", "resolved_at", "resolution", "resolution_method", "confidence_breakdown",
    "location_lat", "location_lng", "is_test", "summary_text", "queue_published_at",
}
DISPATCH_KEYS = {
    "id", "contact_id", "contact_name", "message_sent", "sent_via", "sent_at",
    "used_fallback_template", "contact_reply", "delivery_status",
}
BASE = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)


def create(client, user, **fields):
    r = client.post("/api/alerts", headers=user["headers"], json=fields)
    assert r.status_code == 201, r.text
    return r.json()


def fixture_alerts(client, user, n=5):
    """n alerts one hour apart, oldest first."""
    return [create(client, user, triggered_at=(BASE + timedelta(hours=i)).isoformat()) for i in range(n)]


def test_create_alert_shape(client, user):
    breakdown = {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": False}
    alert = create(
        client, user,
        triggered_at="2026-09-26T21:42:00+05:30",
        confidence_breakdown=breakdown,
        location_lat=12.97,
        location_lng=77.59,
    )
    assert set(alert) == ALERT_KEYS
    uuid.UUID(alert["id"])
    assert datetime.fromisoformat(alert["triggered_at"]) == datetime.fromisoformat("2026-09-26T21:42:00+05:30")
    assert datetime.fromisoformat(alert["triggered_at"]).tzinfo is not None  # offset included
    assert alert["confidence_breakdown"] == breakdown
    assert (alert["location_lat"], alert["location_lng"]) == (12.97, 77.59)
    assert alert["is_test"] is False and alert["resolved_at"] is None and alert["queue_published_at"] is None


def test_create_alert_defaults(client, user):
    before = datetime.now(timezone.utc) - timedelta(seconds=5)
    alert = create(client, user)
    assert datetime.fromisoformat(alert["triggered_at"]) >= before
    assert alert["confidence_breakdown"] is None and alert["is_test"] is False


def test_create_alert_validation(client, user):
    assert client.post("/api/alerts", headers=user["headers"], json={"location_lat": 91}).status_code == 422
    assert client.post("/api/alerts", headers=user["headers"], json={"triggered_at": "yesterday"}).status_code == 422


def test_fetch_alert_detail(client, user):
    alert = create(client, user, is_test=True)
    r = client.get(f"/api/alerts/{alert['id']}", headers=user["headers"])
    assert r.status_code == 200
    detail = r.json()
    assert set(detail) == ALERT_KEYS | {"dispatches"}
    assert detail["id"] == alert["id"] and detail["is_test"] is True and detail["dispatches"] == []


def test_fetch_alert_detail_with_dispatches(client, user):
    contact = client.post("/api/contacts", headers=user["headers"], json={"name": "Priya", "phone": "+15555550100", "role": "primary"}).json()
    alert = create(client, user)
    repo.create_dispatch(alert["id"], contact["id"], "SilentSignal Alert: ...", "sms", False, "sent")
    detail = client.get(f"/api/alerts/{alert['id']}", headers=user["headers"]).json()
    assert len(detail["dispatches"]) == 1
    d = detail["dispatches"][0]
    assert set(d) == DISPATCH_KEYS
    assert d["contact_id"] == contact["id"] and d["contact_name"] == "Priya"
    assert d["sent_via"] == "sms" and d["delivery_status"] == "sent" and d["used_fallback_template"] is False


def test_fetch_alert_404_missing_or_not_owned(client, user, make_user):
    other_alert = create(client, make_user())
    assert client.get(f"/api/alerts/{other_alert['id']}", headers=user["headers"]).status_code == 404
    assert client.get(f"/api/alerts/{uuid.uuid4()}", headers=user["headers"]).status_code == 404


def test_list_newest_first_and_paginate_with_cursor(client, user):
    alerts = fixture_alerts(client, user, 5)
    newest_first = [a["id"] for a in reversed(alerts)]

    page1 = client.get("/api/alerts", headers=user["headers"], params={"limit": 2}).json()
    assert [a["id"] for a in page1["items"]] == newest_first[:2]
    assert page1["next_before"] is not None

    page2 = client.get("/api/alerts", headers=user["headers"], params={"limit": 2, "before": page1["next_before"]}).json()
    assert [a["id"] for a in page2["items"]] == newest_first[2:4]

    page3 = client.get("/api/alerts", headers=user["headers"], params={"limit": 2, "before": page2["next_before"]}).json()
    assert [a["id"] for a in page3["items"]] == newest_first[4:]
    assert page3["next_before"] is None


def test_exact_page_size_has_no_next_cursor(client, user):
    fixture_alerts(client, user, 2)
    page = client.get("/api/alerts", headers=user["headers"], params={"limit": 2}).json()
    assert len(page["items"]) == 2 and page["next_before"] is None


def test_default_limit_is_10(client, user):
    fixture_alerts(client, user, 11)
    page = client.get("/api/alerts", headers=user["headers"]).json()
    assert len(page["items"]) == 10 and page["next_before"] is not None


def test_since_filter(client, user):
    alerts = fixture_alerts(client, user, 5)
    since = (BASE + timedelta(hours=3)).isoformat()  # inclusive
    page = client.get("/api/alerts", headers=user["headers"], params={"since": since}).json()
    assert [a["id"] for a in page["items"]] == [alerts[4]["id"], alerts[3]["id"]]


def test_since_and_before_together(client, user):
    alerts = fixture_alerts(client, user, 5)
    params = {"since": (BASE + timedelta(hours=1)).isoformat(), "before": (BASE + timedelta(hours=3)).isoformat()}
    page = client.get("/api/alerts", headers=user["headers"], params=params).json()
    assert [a["id"] for a in page["items"]] == [alerts[2]["id"], alerts[1]["id"]]


def test_list_is_scoped_to_user(client, user, make_user):
    create(client, make_user())
    assert client.get("/api/alerts", headers=user["headers"]).json() == {"items": [], "next_before": None}


def test_limit_bounds_422(client, user):
    for limit in (0, 101, -1):
        assert client.get("/api/alerts", headers=user["headers"], params={"limit": limit}).status_code == 422
    assert client.get("/api/alerts", headers=user["headers"], params={"limit": 100}).status_code == 200


def test_latest_summary(client, user, internal_headers):
    assert client.get("/api/alerts/latest/summary", headers=user["headers"]).status_code == 404

    create(client, user, triggered_at=BASE.isoformat())
    real = create(client, user, triggered_at=(BASE + timedelta(hours=1)).isoformat())
    create(client, user, triggered_at=(BASE + timedelta(hours=2)).isoformat(), is_test=True)  # newer, but a test
    client.put(f"/api/internal/alerts/{real['id']}/summary", headers=internal_headers, json={"summary_text": "Calm summary."})
    repo.resolve_alert_event(real["id"], "cancelled", "cancelword")

    r = client.get("/api/alerts/latest/summary", headers=user["headers"])
    assert r.status_code == 200
    assert r.json() == {
        "alert_id": real["id"],
        "triggered_at": real["triggered_at"],
        "resolution": "cancelled",
        "summary_text": "Calm summary.",
    }


def test_latest_summary_ignores_test_alerts(client, user):
    create(client, user, is_test=True)
    assert client.get("/api/alerts/latest/summary", headers=user["headers"]).status_code == 404
