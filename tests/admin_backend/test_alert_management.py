"""F.3 — acknowledge / status / assign endpoints: transitions persist, role gates enforced."""
import uuid

import pytest

from admin_backend.db.database import get_conn
from admin_backend.services.alert_service import STATUSES, TRANSITIONS
from tests.admin_backend.helpers import auth, fetch_record, insert_record


def test_list_and_detail(client, tokens):
    record = insert_record(confidence_breakdown={"score": 0.3, "codeword_used": True})
    listed = client.get("/admin/alerts?status=new&include_test=true&limit=500", headers=auth(tokens["operator"]))
    assert listed.status_code == 200
    assert str(record["id"]) in {a["id"] for a in listed.json()}
    hidden = client.get("/admin/alerts?limit=500", headers=auth(tokens["operator"])).json()
    assert str(record["id"]) not in {a["id"] for a in hidden}, "test alerts hidden unless include_test=true"
    assert client.get("/admin/alerts?status=&include_test=true", headers=auth(tokens["operator"])).status_code == 200
    assert client.get("/admin/alerts?status=done", headers=auth(tokens["operator"])).status_code == 422

    detail = client.get(f"/admin/alerts/{record['id']}", headers=auth(tokens["operator"]))
    assert detail.status_code == 200
    body = detail.json()
    assert body["severity"] == "high" and body["status"] == "new" and body["audit"] == []
    assert body["source_alert_event_id"] == str(record["source_alert_event_id"])
    assert client.get(f"/admin/alerts/{uuid.uuid4()}", headers=auth(tokens["operator"])).status_code == 404


def test_operator_acknowledges_and_is_assigned(client, tokens, sessions):
    record = insert_record()
    response = client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=auth(tokens["operator"]))
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "acknowledged"
    assert response.json()["assigned_operator_id"] == sessions["operator"]["admin"]["id"]
    assert response.json()["assigned_operator_email"] == "operator@silentsignal.dev"

    persisted = fetch_record(record["id"])
    assert persisted["status"] == "acknowledged"
    assert str(persisted["assigned_operator_id"]) == sessions["operator"]["admin"]["id"]
    audit = client.get(f"/admin/alerts/{record['id']}", headers=auth(tokens["operator"])).json()["audit"]
    assert [(a["action"], a["actor_email"]) for a in audit] == [("acknowledge_alert", "operator@silentsignal.dev")]

    again = client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=auth(tokens["operator"]))
    assert again.status_code == 409


def test_acknowledge_keeps_existing_assignee(client, tokens, sessions):
    record = insert_record(status="assigned", assigned_operator_id=sessions["operator"]["admin"]["id"])
    response = client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=auth(tokens["admin"]))
    assert response.status_code == 200
    assert response.json()["assigned_operator_id"] == sessions["operator"]["admin"]["id"]


def test_only_admin_and_above_can_close(client, tokens):
    record = insert_record()
    url = f"/admin/alerts/{record['id']}/status"
    assert client.patch(url, json={"status": "closed"}, headers=auth(tokens["operator"])).status_code == 403
    assert fetch_record(record["id"])["status"] == "new"

    response = client.patch(url, json={"status": "closed"}, headers=auth(tokens["admin"]))
    assert response.status_code == 200 and response.json()["status"] == "closed"
    assert fetch_record(record["id"])["status"] == "closed"

    assert client.patch(url, json={"status": "acknowledged"}, headers=auth(tokens["super_admin"])).status_code == 409
    assert client.patch(f"/admin/alerts/{record['id']}/acknowledge", headers=auth(tokens["operator"])).status_code == 409


PAIRS = [(a, b) for a in STATUSES for b in STATUSES]


@pytest.mark.parametrize("current,target", PAIRS, ids=[f"{a}->{b}" for a, b in PAIRS])
def test_status_transitions(client, tokens, sessions, current, target):
    record = insert_record(status=current, assigned_operator_id=sessions["operator"]["admin"]["id"])
    response = client.patch(f"/admin/alerts/{record['id']}/status", json={"status": target}, headers=auth(tokens["admin"]))
    if target in TRANSITIONS[current]:
        assert response.status_code == 200, response.text
        assert fetch_record(record["id"])["status"] == target
    else:
        assert response.status_code == 409
        assert fetch_record(record["id"])["status"] == current


def test_status_validation(client, tokens):
    record = insert_record()
    url = f"/admin/alerts/{record['id']}/status"
    assert client.patch(url, json={"status": "done"}, headers=auth(tokens["admin"])).status_code == 422
    # 'assigned' needs an operator: use /assign instead
    assert client.patch(url, json={"status": "assigned"}, headers=auth(tokens["admin"])).status_code == 409
    assert client.patch(f"/admin/alerts/{uuid.uuid4()}/status", json={"status": "closed"},
                        headers=auth(tokens["admin"])).status_code == 404


def test_assign(client, tokens, sessions):
    record = insert_record()
    url = f"/admin/alerts/{record['id']}/assign"
    operator_id = sessions["operator"]["admin"]["id"]
    assert client.patch(url, json={"operator_id": operator_id}, headers=auth(tokens["operator"])).status_code == 403
    assert client.patch(url, json={"operator_id": str(uuid.uuid4())}, headers=auth(tokens["admin"])).status_code == 404

    response = client.patch(url, json={"operator_id": operator_id}, headers=auth(tokens["admin"]))
    assert response.status_code == 200
    assert response.json()["status"] == "assigned" and response.json()["assigned_operator_id"] == operator_id

    closed = insert_record(status="closed")
    assert client.patch(f"/admin/alerts/{closed['id']}/assign", json={"operator_id": operator_id},
                        headers=auth(tokens["admin"])).status_code == 409


def test_operators_endpoint_is_admin_only(client, tokens):
    assert client.get("/admin/operators", headers=auth(tokens["operator"])).status_code == 403
    assert client.get("/admin/operators", headers=auth(tokens["super_admin"])).status_code == 200


def test_operators_lists_operators_with_active_assignment_counts(client, tokens, sessions):
    operator_id = sessions["operator"]["admin"]["id"]

    def listed() -> list[dict]:
        response = client.get("/admin/operators", headers=auth(tokens["admin"]))
        assert response.status_code == 200
        return response.json()

    before = listed()
    assert [o["email"] for o in before] == sorted(o["email"] for o in before)
    assert "system@silentsignal.internal" not in {o["email"] for o in before}
    assert set(before[0]) == {"id", "email", "active_assignments"}
    with get_conn() as conn:
        roles = {r["role"] for r in conn.execute("SELECT role FROM admin_accounts WHERE id::text = ANY(%s)",
                                                 ([o["id"] for o in before],)).fetchall()}
        expected = conn.execute("SELECT count(*) AS n FROM admin_alert_records WHERE assigned_operator_id = %s"
                                " AND status <> 'closed'", (operator_id,)).fetchone()["n"]
    assert roles == {"operator"}
    seeded = next(o for o in before if o["email"] == "operator@silentsignal.dev")
    assert seeded["id"] == operator_id and seeded["active_assignments"] == expected

    insert_record(status="acknowledged", assigned_operator_id=operator_id)  # counts
    insert_record(status="closed", assigned_operator_id=operator_id)  # does not count
    after = next(o for o in listed() if o["id"] == operator_id)
    assert after["active_assignments"] == expected + 1
