"""Operator picker for PATCH /admin/alerts/{id}/assign. Read-only (no audit)."""
from fastapi import APIRouter, Depends

from admin_backend.db.database import get_conn
from admin_backend.services.alert_service import list_operators
from admin_backend.services.rbac import CurrentAdmin, require_role

router = APIRouter(prefix="/admin/operators", tags=["operators"])


@router.get("")
def operators(admin: CurrentAdmin = Depends(require_role("admin"))):
    with get_conn() as conn:
        return list_operators(conn)
