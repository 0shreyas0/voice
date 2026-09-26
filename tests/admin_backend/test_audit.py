"""F.7 — every mutating admin endpoint produces exactly one audit row per call."""
import uuid

import pytest

from admin_backend.main import app
from tests.admin_backend.helpers import audit_rows, auth, insert_record, login

NOT_AUDITED = {("POST", "/admin/auth/login")}  # issues a token, mutates nothing


@pytest.fixture(scope="module")
def actor(client, tokens):
    """A fresh super_admin used only by this module, so its audit rows can be counted exactly."""
    email, password = f"audit-{uuid.uuid4()}@test.dev", "password-123"
    created = client.post("/admin/accounts", json={"email": email, "password": password, "role": "super_admin"},
                          headers=auth(tokens["super_admin"]))
    assert created.status_code == 201
    session = login(client, email, password)
    return {"id": session["admin"]["id"], "headers": auth(session["access_token"])}


def _mutating_routes() -> set[tuple[str, str]]:
    return {
        (method.upper(), path)
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if method in ("post", "put", "patch", "delete")
    } - NOT_AUDITED


def test_every_mutating_endpoint_writes_exactly_one_audit_row(client, actor):
    record = insert_record()
    rule_body = {"name": f"audit-test-{uuid.uuid4()}", "rule_type": "escalate_unacknowledged",
                 "config": {"timeout_seconds": 600}, "active": False}  # inactive: never affects live routing
    state = {}
    calls = [  # (method, route template, expected action, request builder)
        ("POST", "/admin/accounts", "create_admin_account",
         lambda: ("/admin/accounts", {"email": f"{uuid.uuid4()}@test.dev", "password": "password-123", "role": "admin"})),
        ("POST", "/admin/routing-rules", "create_routing_rule", lambda: ("/admin/routing-rules", rule_body)),
        ("PUT", "/admin/routing-rules/{rule_id}", "update_routing_rule",
         lambda: (f"/admin/routing-rules/{state['rule_id']}", {"priority": 99})),
        ("DELETE", "/admin/routing-rules/{rule_id}", "delete_routing_rule",
         lambda: (f"/admin/routing-rules/{state['rule_id']}", None)),
        ("PATCH", "/admin/alerts/{alert_id}/assign", "assign_alert",
         lambda: (f"/admin/alerts/{record['id']}/assign", {"operator_id": actor["id"]})),
        ("PATCH", "/admin/alerts/{alert_id}/acknowledge", "acknowledge_alert",
         lambda: (f"/admin/alerts/{record['id']}/acknowledge", None)),
        ("PATCH", "/admin/alerts/{alert_id}/status", "update_alert_status",
         lambda: (f"/admin/alerts/{record['id']}/status", {"status": "closed"})),
        ("POST", "/admin/analytics/rollup", "run_analytics_rollup", lambda: ("/admin/analytics/rollup", {})),
    ]
    assert {(m, t) for m, t, _, _ in calls} == _mutating_routes(), "a mutating endpoint is missing from this test"

    for method, template, action, build in calls:
        before = audit_rows(actor_id=actor["id"])
        url, body = build()
        response = client.request(method, url, headers=actor["headers"], **({"json": body} if body is not None else {}))
        assert 200 <= response.status_code < 300, (template, response.text)
        if template == "/admin/routing-rules":
            state["rule_id"] = response.json()["id"]
        new_rows = audit_rows(actor_id=actor["id"])[len(before):]
        assert [r["action"] for r in new_rows] == [action], template


def test_rejected_calls_write_no_audit_rows(client, actor):
    closed = insert_record(status="closed")
    before = len(audit_rows(actor_id=actor["id"]))
    assert client.patch(f"/admin/alerts/{closed['id']}/acknowledge", headers=actor["headers"]).status_code == 409
    assert client.patch(f"/admin/alerts/{closed['id']}/status", json={"status": "new"},
                        headers=actor["headers"]).status_code == 409
    bad_rule = {"name": "bad", "rule_type": "escalate_unacknowledged", "config": {}}
    assert client.post("/admin/routing-rules", json=bad_rule, headers=actor["headers"]).status_code == 422
    assert client.delete(f"/admin/routing-rules/{uuid.uuid4()}", headers=actor["headers"]).status_code == 404
    assert len(audit_rows(actor_id=actor["id"])) == before


def test_audit_endpoint_filters_by_target(client, tokens, actor):
    record = insert_record()
    client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=actor["headers"])
    response = client.get(f"/admin/audit?target_type=admin_alert_records&target_id={record['id']}",
                          headers=auth(tokens["admin"]))
    assert response.status_code == 200
    rows = response.json()
    assert len(rows) == 1 and rows[0]["action"] == "acknowledge_alert" and rows[0]["actor_id"] == actor["id"]
    assert client.get("/admin/audit?limit=5&target_type=&target_id=", headers=auth(tokens["admin"])).status_code == 200
    assert client.get("/admin/audit?target_id=nope", headers=auth(tokens["admin"])).status_code == 422
