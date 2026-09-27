"""Detection entry point (CONTRACTS §2.2): protection session + evaluate.

/session/start optionally takes a calm-speech calibration clip -> compute_baseline(), stored in
ss:baseline:{user_id} (TTL BASELINE_TTL_SECONDS, deleted by /session/stop).

/evaluate, in order:
1. pending alert + cancel word in transcript -> resolve it cancelled/cancelword, trigger=false
2. amplitude_db -> extract_features() with the stored baseline, ambient_floor_db and f0_hz;
   explicitly supplied stress/breathing/silence win
3. codeword_used = phrase_in_transcript(codeword, transcript); manual_trigger passed through
4. fuse(signals, sensitivity_level)   (deterministic, no LLM)
5. trigger -> alert_trigger.handle_trigger (dedupes against a pending/active alert)
"""
import json
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, FiniteFloat

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.db.database import get_redis
from user_backend.services import alert_trigger
from user_backend.services.audio_features import extract_features
from user_backend.services.calibration import compute_baseline
from user_backend.services.fusion_engine import fuse
from user_backend.services.phrase_match import phrase_in_transcript

import base64
import logging
from google import genai
from google.genai import types

from user_backend.config import get_settings

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/detection", tags=["detection"])

BASELINE_TTL_SECONDS = 7200

Hz = Annotated[float, Field(ge=0, allow_inf_nan=False)]


def baseline_key(user_id) -> str:
    return f"ss:baseline:{user_id}"


class SessionStartIn(BaseModel):
    calibration_db: list[FiniteFloat] | None = Field(default=None, max_length=2000)
    calibration_f0_hz: list[FiniteFloat] | None = Field(default=None, max_length=2000)


class EvaluateIn(BaseModel):
    stress: float | None = Field(default=None, allow_inf_nan=False)
    breathing: float | None = Field(default=None, allow_inf_nan=False)
    silence_seconds: float | None = Field(default=None, allow_inf_nan=False)
    amplitude_db: list[float] | None = Field(default=None, max_length=20_000)
    frame_ms: int | None = Field(default=None, gt=0)
    ambient_floor_db: float | None = Field(default=None, ge=-160, le=0, allow_inf_nan=False)
    f0_hz: list[Hz] | None = Field(default=None, max_length=20_000)
    transcript: str | None = Field(default=None, max_length=10_000)
    audio_base64: str | None = Field(default=None)
    audio_mime_type: str | None = Field(default="audio/webm")
    location_lat: float | None = Field(default=None, ge=-90, le=90)
    location_lng: float | None = Field(default=None, ge=-180, le=180)
    manual_trigger: bool = False  # the user held the app's "notify circle" control


def _transcribe_audio(audio_b64: str, mime_type: str = "audio/webm") -> str:
    settings = get_settings()
    if not settings.gemini_api_key:
        return ""
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        audio_bytes = base64.b64decode(audio_b64)
        clean_mime = (mime_type or "audio/webm").split(";")[0].strip()
        model_name = settings.gemini_liaison_model or "gemini-3.5-flash-lite"
        resp = client.models.generate_content(
            model=model_name,
            contents=[
                types.Part.from_bytes(data=audio_bytes, mime_type=clean_mime),
                "Transcribe any spoken words in plain text. Return only the transcript, or an empty string if no speech is detected."
            ]
        )
        return (resp.text or "").strip()
    except Exception as e:
        log.warning("Server-side audio transcription failed: %s", e)
        return ""


def _response(**fields) -> dict:
    base = dict.fromkeys(
        ("trigger", "confidence_breakdown", "alert_event_id", "cancel_window_seconds", "dispatch_at",
         "cancelled_alert_id", "pending_alert_id", "transcript")
    )
    base["trigger"] = False
    return {**base, **fields}


@router.post("/session/start")
def start_session(body: SessionStartIn | None = None, user: CurrentUser = Depends(get_current_user)):
    r = get_redis()
    key = alert_trigger.protection_key(user.id)
    r.set(key, json.dumps({"started_at": datetime.now(timezone.utc).isoformat()}), nx=True)  # keep original start
    if body is not None and body.calibration_db is not None:
        baseline = compute_baseline(body.calibration_db, body.calibration_f0_hz)
        r.set(baseline_key(user.id), json.dumps(baseline), ex=BASELINE_TTL_SECONDS)
    stored = r.get(baseline_key(user.id))
    config = repo.get_safety_config(user.id) or {}
    return {
        "protection_active": True,
        "protection_started_at": json.loads(r.get(key))["started_at"],
        "baseline": json.loads(stored) if stored else None,
        # plaintext (locked decision) so the phone can spot the code word on-device when offline
        "keywords": {"codeword": config.get("codeword"), "cancelword": config.get("cancelword")},
    }


@router.post("/session/stop")
def stop_session(user: CurrentUser = Depends(get_current_user)):
    # Stopping protection does not cancel an alert that is already counting down or dispatched.
    get_redis().delete(alert_trigger.protection_key(user.id), baseline_key(user.id))
    return {"protection_active": False}


@router.post("/evaluate")
def evaluate(body: EvaluateIn, user: CurrentUser = Depends(get_current_user)):
    if not get_redis().exists(alert_trigger.protection_key(user.id)):
        raise HTTPException(status_code=409, detail="protection session not active")
    if body.amplitude_db is not None and body.frame_ms is None:
        raise HTTPException(status_code=422, detail="frame_ms is required with amplitude_db")
    if body.f0_hz is not None and (body.amplitude_db is None or len(body.f0_hz) != len(body.amplitude_db)):
        raise HTTPException(status_code=422, detail="f0_hz needs amplitude_db of the same length")
    config = repo.get_safety_config(user.id) or {}
    transcript = body.transcript or ""
    mime_type = body.audio_mime_type or "audio/webm"
    if not transcript and body.audio_base64:
        transcript = _transcribe_audio(body.audio_base64, mime_type)
    elif body.audio_base64:
        audio_transcript = _transcribe_audio(body.audio_base64, mime_type)
        if audio_transcript:
            transcript = f"{transcript} {audio_transcript}".strip()

    # 1. cancel word during the countdown
    pending_id = alert_trigger.pending_alert_id(user.id)
    if pending_id and config.get("cancelword") and phrase_in_transcript(config["cancelword"], transcript):
        if alert_trigger.resolve(pending_id, "cancelled", "cancelword") is not None:
            return _response(cancelled_alert_id=pending_id, transcript=transcript)

    # 2. signals: server-side features from the envelope, explicit fields win
    signals = {}
    if body.amplitude_db is not None:
        stored = get_redis().get(baseline_key(user.id))
        signals = extract_features(body.amplitude_db, body.frame_ms, baseline=json.loads(stored) if stored else None,
                                   ambient_floor_db=body.ambient_floor_db, f0_hz=body.f0_hz)
    for name in ("stress", "breathing", "silence_seconds"):
        if getattr(body, name) is not None:
            signals[name] = getattr(body, name)

    # 3. codeword / manual trigger
    signals["codeword_used"] = bool(config.get("codeword")) and phrase_in_transcript(config["codeword"], transcript)
    signals["manual_trigger"] = body.manual_trigger

    # 4. deterministic fusion
    result = fuse(signals, config.get("sensitivity_level") or "medium")

    # 5. start the alert (or report the one already pending/active)
    if result["trigger"]:
        started = alert_trigger.handle_trigger(user.id, result, (body.location_lat, body.location_lng))
        return _response(trigger=True, confidence_breakdown=result["confidence_breakdown"], transcript=transcript, **started)
    return _response(confidence_breakdown=result["confidence_breakdown"],
                     pending_alert_id=alert_trigger.current_alert_id(user.id),
                     transcript=transcript)
