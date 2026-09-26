"""Analytics endpoints (M21). Reads only the precomputed analytics_daily_rollup table."""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from admin_backend.db.database import get_conn
from admin_backend.services.analytics_rollup import rollup_day
from admin_backend.services.audit_service import record_audit
from admin_backend.services.rbac import CurrentAdmin, require_role

router = APIRouter(prefix="/admin/analytics", tags=["analytics"])


class RollupRequest(BaseModel):
    day: date | None = None


@router.get("/daily")
def daily(days: int = Query(30, ge=1, le=366), admin: CurrentAdmin = Depends(require_role("operator"))):
    since = datetime.now(timezone.utc).date() - timedelta(days=days - 1)
    with get_conn() as conn:
        return conn.execute("SELECT * FROM analytics_daily_rollup WHERE day >= %s ORDER BY day DESC", (since,)).fetchall()


@router.post("/rollup")
def run_rollup_now(body: RollupRequest | None = None, admin: CurrentAdmin = Depends(require_role("admin"))):
    day = (body and body.day) or datetime.now(timezone.utc).date()
    with get_conn() as conn:
        row = rollup_day(conn, day)
        record_audit(conn, admin.id, "run_analytics_rollup", "analytics_daily_rollup", None, {"day": day, "row": row})
    return row
