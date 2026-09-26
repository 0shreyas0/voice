"""Audit log viewer (M22)."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from admin_backend.db.database import get_conn
from admin_backend.services.rbac import CurrentAdmin, require_role

router = APIRouter(prefix="/admin/audit", tags=["audit"])


@router.get("")
def list_audit(
    limit: int = Query(100, ge=1, le=1000),
    target_type: str | None = None,
    target_id: str | None = None,  # empty string = no filter
    admin: CurrentAdmin = Depends(require_role("admin")),
):
    where, params = [], []
    if target_type:
        where.append("l.target_type = %s")
        params.append(target_type)
    if target_id:
        try:
            UUID(target_id)
        except ValueError:
            raise HTTPException(422, "target_id must be a UUID") from None
        where.append("l.target_id = %s")
        params.append(target_id)
    sql = (
        "SELECT l.id, l.actor_id, a.email AS actor_email, l.action, l.target_type, l.target_id, l.details, l.occurred_at"
        " FROM audit_log l JOIN admin_accounts a ON a.id = l.actor_id"
        + (" WHERE " + " AND ".join(where) if where else "")
        + " ORDER BY l.occurred_at DESC, l.id LIMIT %s"
    )
    with get_conn() as conn:
        return conn.execute(sql, (*params, limit)).fetchall()
