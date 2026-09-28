"""Resolve, dispatch and test-alert endpoints (CONTRACTS §2.2).

POST /api/alerts/{id}/dispatch is internal-only and goes through the same
alert_trigger.dispatch_to_contact path as the fallback template (one write path).
"""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user, get_user_or_internal, require_internal
from user_backend.services import alert_trigger

# Hard-coded on purpose (also in mcp_server/mcp_server.py): no request field can change it.
TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."

USER_RESOLUTIONS = ("cancelled", "confirmed")

router = APIRouter(tags=["dispatch"])


class ResolveIn(BaseModel):
    resolution: Literal["cancelled", "confirmed", "contact_acknowledged", "timed_out"]
    resolution_method: str | None = Field(default=None, max_length=50)


class DispatchIn(BaseModel):
    contact_id: UUID
    message: str = Field(min_length=1, max_length=1600)
    sent_via: Literal["sms"] = "sms"  # SMS only: contacts are phone numbers with no push devices
    used_fallback_template: bool


class SendTestAlertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    contact_id: UUID


@router.post("/api/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: UUID, body: ResolveIn, caller: CurrentUser | None = Depends(get_user_or_internal)):
    alert = repo.get_alert_event(alert_id, user_id=caller.id if caller else None)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    if caller is not None and body.resolution not in USER_RESOLUTIONS:
        raise HTTPException(status_code=403, detail="users may only resolve an alert as cancelled or confirmed")
    resolved = alert_trigger.resolve(alert_id, body.resolution, body.resolution_method)
    if resolved is None:
        raise HTTPException(status_code=409, detail="alert already resolved")
    return repo.alert_public(resolved)


@router.post("/api/alerts/{alert_id}/dispatch", status_code=201, dependencies=[Depends(require_internal)])
def dispatch(alert_id: UUID, body: DispatchIn):
    alert = repo.get_alert_event(alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail="alert not found")
    contact = repo.get_contact(alert["user_id"], body.contact_id)
    if contact is None:
        raise HTTPException(status_code=404, detail="contact not found")
    if alert["resolution"] == "cancelled":
        raise HTTPException(status_code=409, detail="alert cancelled")
    if contact.get("is_verified") is False:
        raise HTTPException(status_code=403, detail="contact must be verified before emergency dispatch")
    try:
        return alert_trigger.dispatch_to_contact(alert, contact, body.message, body.used_fallback_template)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.post("/api/test-alert", status_code=201)
def send_test_alert(body: SendTestAlertIn, user: CurrentUser = Depends(get_current_user)):
    contact = repo.get_contact(user.id, body.contact_id)
    if contact is None:
        raise HTTPException(status_code=404, detail="contact not found")
    if contact.get("is_verified") is False:
        raise HTTPException(status_code=403, detail="contact must be verified before emergency dispatch")
    alert = repo.create_alert_event(user.id, is_test=True)  # never published to the queue
    message = TEST_ALERT_TEMPLATE.format(user_name=user.name)
    try:
        result = alert_trigger.dispatch_to_contact(alert, contact, message, used_fallback_template=False)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {"alert_event_id": alert["id"], "dispatch_id": result["dispatch_id"], "message_sent": message,
            "delivery_status": result["delivery_status"]}
