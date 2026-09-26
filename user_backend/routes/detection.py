"""Detection entry point (CONTRACTS §2.2): protection session + evaluate.

/evaluate, in order:
1. pending alert + cancel word in transcript -> resolve it cancelled/cancelword, trigger=false
2. amplitude_db -> extract_features(); explicitly supplied stress/breathing/silence win
3. codeword_used = phrase_in_transcript(codeword, transcript)
4. fuse(signals, sensitivity_level)   (deterministic, no LLM)
5. trigger -> alert_trigger.handle_trigger (dedupes against a pending/active alert)
"""
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.db.database import get_redis
from user_backend.services import alert_trigger
from user_backend.services.audio_features import extract_features
from user_backend.services.fusion_engine import fuse
from user_backend.services.phrase_match import phrase_in_transcript

router = APIRouter(prefix="/api/detection", tags=["detection"])


class EvaluateIn(BaseModel):
    stress: float | None = Field(default=None, allow_inf_nan=False)
    breathing: float | None = Field(default=None, allow_inf_nan=False)
    silence_seconds: float | None = Field(default=None, allow_inf_nan=False)
    amplitude_db: list[float] | None = Field(default=None, max_length=20_000)
    frame_ms: int | None = Field(default=None, gt=0)
    transcript: str | None = Field(default=None, max_length=10_000)
    location_lat: float | None = Field(default=None, ge=-90, le=90)
    location_lng: float | None = Field(default=None, ge=-180, le=180)


def _response(**fields) -> dict:
    base = dict.fromkeys(
        ("trigger", "confidence_breakdown", "alert_event_id", "cancel_window_seconds", "dispatch_at",
         "cancelled_alert_id", "pending_alert_id")
    )
    base["trigger"] = False
    return {**base, **fields}


@router.post("/session/start")
def start_session(user: CurrentUser = Depends(get_current_user)):
    r = get_redis()
    key = alert_trigger.protection_key(user.id)
    r.set(key, json.dumps({"started_at": datetime.now(timezone.utc).isoformat()}), nx=True)  # keep original start
    return {"protection_active": True, "protection_started_at": json.loads(r.get(key))["started_at"]}


@router.post("/session/stop")
def stop_session(user: CurrentUser = Depends(get_current_user)):
    # Stopping protection does not cancel an alert that is already counting down or dispatched.
    get_redis().delete(alert_trigger.protection_key(user.id))
    return {"protection_active": False}


@router.post("/evaluate")
def evaluate(body: EvaluateIn, user: CurrentUser = Depends(get_current_user)):
    if not get_redis().exists(alert_trigger.protection_key(user.id)):
        raise HTTPException(status_code=409, detail="protection session not active")
    if body.amplitude_db is not None and body.frame_ms is None:
        raise HTTPException(status_code=422, detail="frame_ms is required with amplitude_db")
    config = repo.get_safety_config(user.id) or {}
    transcript = body.transcript or ""

    # 1. cancel word during the countdown
    pending_id = alert_trigger.pending_alert_id(user.id)
    if pending_id and config.get("cancelword") and phrase_in_transcript(config["cancelword"], transcript):
        if alert_trigger.resolve(pending_id, "cancelled", "cancelword") is not None:
            return _response(cancelled_alert_id=pending_id)

    # 2. signals: server-side features from the envelope, explicit fields win
    signals = extract_features(body.amplitude_db, body.frame_ms) if body.amplitude_db is not None else {}
    for name in ("stress", "breathing", "silence_seconds"):
        if getattr(body, name) is not None:
            signals[name] = getattr(body, name)

    # 3. codeword
    signals["codeword_used"] = bool(config.get("codeword")) and phrase_in_transcript(config["codeword"], transcript)

    # 4. deterministic fusion
    result = fuse(signals, config.get("sensitivity_level") or "medium")

    # 5. start the alert (or report the one already pending/active)
    if result["trigger"]:
        started = alert_trigger.handle_trigger(user.id, result, (body.location_lat, body.location_lng))
        return _response(trigger=True, confidence_breakdown=result["confidence_breakdown"], **started)
    return _response(confidence_breakdown=result["confidence_breakdown"],
                     pending_alert_id=alert_trigger.current_alert_id(user.id))
