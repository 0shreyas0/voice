"""Alert management endpoints (M19). Every mutation writes exactly one audit row in its transaction."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from admin_backend.db.database import get_conn
from admin_backend.services.alert_service import ALERT_SELECT, STATUSES, TARGET_TYPE, TRANSITIONS, fetch_alert, to_admin_alert
from admin_backend.services.audit_service import record_audit
from admin_backend.services.rbac import CurrentAdmin, require_role

router = APIRouter(prefix="/admin/alerts", tags=["alerts"])

Status = Literal["new", "assigned", "acknowledged", "escalated", "closed"]


class StatusUpdate(BaseModel):
    status: Status


class AssignRequest(BaseModel):
    operator_id: UUID


def _lock(conn, alert_id: UUID) -> dict:
    record = conn.execute("SELECT * FROM admin_alert_records WHERE id = %s FOR UPDATE", (alert_id,)).fetchone()
    if record is None:
        raise HTTPException(404, "alert not found")
    return record


@router.get("")
def list_alerts(
    status: str | None = None,  # empty string = no filter
    limit: int = Query(50, ge=1, le=500),
    include_test: bool = False,
    admin: CurrentAdmin = Depends(require_role("operator")),
):
    where, params = [], []
    if status:
        if status not in STATUSES:
            raise HTTPException(422, f"status must be one of {', '.join(STATUSES)}")
        where.append("r.status = %s")
        params.append(status)
    if not include_test:
        where.append("NOT r.is_test")
    sql = ALERT_SELECT + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY r.triggered_at DESC LIMIT %s"
    with get_conn() as conn:
        return [to_admin_alert(row) for row in conn.execute(sql, (*params, limit)).fetchall()]


@router.get("/{alert_id}")
def get_alert(alert_id: UUID, admin: CurrentAdmin = Depends(require_role("operator"))):
    with get_conn() as conn:
        alert = fetch_alert(conn, alert_id)
        if alert is None:
            raise HTTPException(404, "alert not found")
        alert["audit"] = conn.execute(
            """
            SELECT l.id, l.actor_id, a.email AS actor_email, l.action, l.target_type, l.target_id, l.details, l.occurred_at
            FROM audit_log l JOIN admin_accounts a ON a.id = l.actor_id
            WHERE l.target_type = %s AND l.target_id = %s ORDER BY l.occurred_at, l.id
            """,
            (TARGET_TYPE, alert_id),
        ).fetchall()
    return alert


@router.patch("/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: UUID, admin: CurrentAdmin = Depends(require_role("operator"))):
    with get_conn() as conn:
        record = _lock(conn, alert_id)
        if "acknowledged" not in TRANSITIONS[record["status"]]:
            raise HTTPException(409, f"cannot acknowledge an alert with status {record['status']}")
        operator_id = record["assigned_operator_id"] or admin.id
        conn.execute(
            "UPDATE admin_alert_records SET status = 'acknowledged', assigned_operator_id = %s WHERE id = %s",
            (operator_id, alert_id),
        )
        record_audit(conn, admin.id, "acknowledge_alert", TARGET_TYPE, alert_id,
                     {"from": record["status"], "to": "acknowledged", "assigned_operator_id": operator_id})
        return fetch_alert(conn, alert_id)


@router.patch("/{alert_id}/status")
def update_status(alert_id: UUID, body: StatusUpdate, admin: CurrentAdmin = Depends(require_role("admin"))):
    with get_conn() as conn:
        record = _lock(conn, alert_id)
        if body.status not in TRANSITIONS[record["status"]]:
            raise HTTPException(409, f"invalid status transition {record['status']} -> {body.status}")
        if body.status == "assigned" and record["assigned_operator_id"] is None:
            raise HTTPException(409, "alert has no assigned operator; use PATCH /admin/alerts/{id}/assign")
        conn.execute("UPDATE admin_alert_records SET status = %s WHERE id = %s", (body.status, alert_id))
        record_audit(conn, admin.id, "update_alert_status", TARGET_TYPE, alert_id,
                     {"from": record["status"], "to": body.status})
        return fetch_alert(conn, alert_id)


@router.patch("/{alert_id}/assign")
def assign_alert(alert_id: UUID, body: AssignRequest, admin: CurrentAdmin = Depends(require_role("admin"))):
    with get_conn() as conn:
        record = _lock(conn, alert_id)
        if record["status"] == "closed":
            raise HTTPException(409, "cannot assign a closed alert")
        if conn.execute("SELECT 1 FROM admin_accounts WHERE id = %s", (body.operator_id,)).fetchone() is None:
            raise HTTPException(404, "operator account not found")
        new_status = "assigned" if record["status"] == "new" else record["status"]
        conn.execute(
            "UPDATE admin_alert_records SET assigned_operator_id = %s, status = %s WHERE id = %s",
            (body.operator_id, new_status, alert_id),
        )
        record_audit(conn, admin.id, "assign_alert", TARGET_TYPE, alert_id,
                     {"operator_id": body.operator_id, "previous_operator_id": record["assigned_operator_id"],
                      "from": record["status"], "to": new_status})
        return fetch_alert(conn, alert_id)
