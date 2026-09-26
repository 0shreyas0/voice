"""Alert history (M8): record, list (cursor-paginated), latest summary, detail.

POST here only records a row — no dispatch, no queue publish (that is the detection path).
"""
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class AlertIn(BaseModel):
    triggered_at: datetime | None = None
    confidence_breakdown: dict | None = None
    location_lat: float | None = Field(default=None, ge=-90, le=90)
    location_lng: float | None = Field(default=None, ge=-180, le=180)
    is_test: bool = False


def alert_detail(alert: dict) -> dict:
    """API `AlertDetail`: Alert + its dispatch log."""
    return {**repo.alert_public(alert), "dispatches": repo.list_dispatches(alert["id"])}


@router.post("", status_code=201)
def create_alert(body: AlertIn, user: CurrentUser = Depends(get_current_user)):
    alert = repo.create_alert_event(user.id, **body.model_dump())
    return repo.alert_public(alert)


@router.get("")
def list_alerts(
    since: datetime | None = None,
    before: datetime | None = None,
    limit: int = Query(10, ge=1, le=100),
    user: CurrentUser = Depends(get_current_user),
):
    rows = repo.list_alert_events(user.id, since=since, before=before, limit=limit + 1)
    items = rows[:limit]
    next_before = items[-1]["triggered_at"] if len(rows) > limit else None
    return {"items": [repo.alert_public(r) for r in items], "next_before": next_before}


# Must stay above /{alert_id}.
@router.get("/latest/summary")
def latest_summary(user: CurrentUser = Depends(get_current_user)):
    alert = repo.get_latest_alert_event(user.id)
    if alert is None:
        raise HTTPException(status_code=404, detail="no alerts yet")
    return {
        "alert_id": alert["id"],
        "triggered_at": alert["triggered_at"],
        "resolution": alert["resolution"],
        "summary_text": alert["summary_text"],
    }


@router.get("/{alert_id}")
def get_alert(alert_id: UUID, user: CurrentUser = Depends(get_current_user)):
    alert = repo.get_alert_event(alert_id, user_id=user.id)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    return alert_detail(alert)
