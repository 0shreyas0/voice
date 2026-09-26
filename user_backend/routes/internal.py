"""Internal service endpoints (X-Internal-Key) for the Liaison and Incident Review agents."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from user_backend import repo
from user_backend.auth import require_internal
from user_backend.routes.alerts import alert_detail
from user_backend.services.sms_dispatch import location_link

router = APIRouter(prefix="/api/internal", tags=["internal"], dependencies=[Depends(require_internal)])


class SummaryIn(BaseModel):
    summary_text: str


@router.get("/alerts/{alert_id}/context")
def alert_context(alert_id: UUID):
    alert = repo.get_alert_event(alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    user = repo.get_user(alert["user_id"])
    return {
        "alert": alert_detail(alert),
        "user": {"id": user["id"], "name": user["name"], "email": user["email"]},
        "contacts": repo.list_contacts(alert["user_id"]),
        "location_link": location_link(alert["location_lat"], alert["location_lng"]),
    }


@router.put("/alerts/{alert_id}/summary")
def set_summary(alert_id: UUID, body: SummaryIn):
    alert = repo.set_summary(alert_id, body.summary_text)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    return repo.alert_public(alert)

