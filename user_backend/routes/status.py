"""Current protection status. Detection state lives in Redis (CONTRACTS §4, written by AGENT-DETECTION)."""
import json

from fastapi import APIRouter, Depends

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.db.database import get_redis

router = APIRouter(tags=["status"])


@router.get("/api/status")
def get_status(user: CurrentUser = Depends(get_current_user)):
    r = get_redis()
    protection, pending, active = r.mget(
        f"ss:protection:{user.id}", f"ss:pending_alert:{user.id}", f"ss:active_alert:{user.id}"
    )
    config = repo.get_safety_config(user.id)
    pending_alert = None
    if pending:
        data = json.loads(pending)
        pending_alert = {"alert_event_id": data["alert_event_id"], "dispatch_at": data["dispatch_at"]}
    return {
        "protection_active": protection is not None,
        "protection_started_at": json.loads(protection).get("started_at") if protection else None,
        "sensitivity_level": config["sensitivity_level"] if config else "medium",
        "pending_alert": pending_alert,
        "active_alert_id": active,
    }
