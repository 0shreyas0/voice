import base64
import binascii
import threading
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from user_backend import repo
from user_backend.auth import CurrentUser, get_current_user
from user_backend.config import get_settings
from user_backend.db.database import get_redis
from user_backend.services import alert_trigger, beacon
from user_backend.services.fusion_engine import fuse

router = APIRouter(tags=["beacon"])

RATE_LIMIT_PER_MINUTE = 10


class DeviceIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)
    public_key: str = Field(min_length=40, max_length=64)


class RelayIn(BaseModel):
    packet_b64: str = Field(max_length=1024)
    relay_path: list[Any] = Field(default_factory=list, max_length=256)


_ALERT_LOCKS = [threading.Lock() for _ in range(64)]


def _alert_lock(owner_id, client_alert_id: str) -> threading.Lock:
    return _ALERT_LOCKS[hash((str(owner_id), client_alert_id)) % len(_ALERT_LOCKS)]


def _backend_key() -> bytes:
    try:
        key = base64.b64decode(get_settings().beacon_private_key, validate=True)
    except binascii.Error:
        key = b""
    if len(key) != 32:
        raise HTTPException(status_code=503, detail="Beacon Link is not configured")
    return key


def _answer(accepted: bool, reason: str, alert_event_id=None, duplicate: bool = False) -> dict:
    return {"accepted": accepted, "duplicate": duplicate, "reason": reason,
            "alert_event_id": str(alert_event_id) if alert_event_id else None}


def _rate_ok(device_id: str) -> bool:
    r = get_redis()
    key = f"ss:beacon_rate:{device_id}"
    count = r.incr(key)
    if count == 1:
        r.expire(key, 60)
    return count <= RATE_LIMIT_PER_MINUTE


def _start_beacon_alert(user_id, header: dict, payload: dict, relay_path: list[dict]):
    config = repo.get_safety_config(user_id) or {}
    result = fuse(beacon.beacon_signals(payload), config.get("sensitivity_level") or "medium")
    result["confidence_breakdown"]["source"] = "beacon_link"
    result["confidence_breakdown"]["beacon"] = {
        "hop_count": header["hop_count"],
        "relay_path": relay_path,
        "packet_created_at": datetime.fromtimestamp(header["created_at"], timezone.utc).isoformat(),
        "received_at": datetime.now(timezone.utc).isoformat(),
        "battery": payload.get("bat") if isinstance(payload.get("bat"), int) else None,
    }
    is_test = payload.get("test") is True
    started = alert_trigger.handle_trigger(user_id, result, beacon.payload_location(payload), is_test=is_test)
    if started["alert_event_id"] is None and is_test:
        return None
    alert_id = started["alert_event_id"] or started["pending_alert_id"]
    alert_trigger.resolve(alert_id, "confirmed", "beacon_link")
    return alert_id


def _deliver(owner_id, client_alert_id: str, header: dict, payload: dict, relay_path: list[dict], delivery: dict) -> dict:
    existing = repo.find_beacon_alert_id(owner_id, client_alert_id)
    if header["type"] == "cancel":
        if existing:
            repo.set_beacon_delivery_alert(delivery["id"], existing)
        return _answer(True, "already_dispatched" if existing else "ok", existing)
    if existing:
        repo.set_beacon_delivery_alert(delivery["id"], existing)
        return _answer(True, "ok", existing)
    if repo.beacon_cancel_seen(owner_id, client_alert_id):
        return _answer(True, "cancelled_before_delivery")
    alert_id = _start_beacon_alert(owner_id, header, payload, relay_path)
    if alert_id is None:
        return _answer(True, "busy")
    repo.set_beacon_delivery_alert(delivery["id"], alert_id)
    return _answer(True, "ok", alert_id)


@router.get("/api/beacon/public-key")
def public_key():
    key = beacon.public_key_for(_backend_key())
    return {"public_key": base64.b64encode(key).decode(), "version": beacon.BEACON_VERSION}


@router.post("/api/beacon/devices", status_code=201)
def register_device(body: DeviceIn, user: CurrentUser = Depends(get_current_user)):
    _backend_key()
    try:
        key = base64.b64decode(body.public_key, validate=True)
    except binascii.Error as exc:
        raise HTTPException(status_code=422, detail="public_key must be base64") from exc
    if len(key) != 32:
        raise HTTPException(status_code=422, detail="public_key must be a 32-byte Ed25519 key")
    row = repo.upsert_device_key(user.id, body.device_id, body.public_key)
    if row is None:
        raise HTTPException(status_code=409, detail="this device is registered to another account")
    return {"device_id": row["device_id"], "public_key": row["public_key"]}


@router.post("/api/beacon/relay")
def relay(body: RelayIn, user: CurrentUser = Depends(get_current_user)):
    backend_key = _backend_key()
    try:
        header, ciphertext = beacon.parse_packet(base64.b64decode(body.packet_b64, validate=True))
        payload_bytes, signature = beacon.open_packet(ciphertext, backend_key)
        payload = beacon.read_payload(payload_bytes)
    except (binascii.Error, beacon.PacketError):
        return _answer(False, "malformed")
    stored = repo.get_device_key(payload["dev"])
    device = {"user_id": stored["user_id"], "public_key": base64.b64decode(stored["public_key"])} if stored else None
    verdict = beacon.check_beacon_packet(header, payload, payload_bytes, signature, device,
                                         datetime.now(timezone.utc), repo.beacon_msg_seen(header["msg_id"]))
    if verdict["reason"] == "replay":
        return _answer(True, "replay", duplicate=True)
    if not verdict["accept"]:
        return _answer(False, verdict["reason"])
    owner_id = stored["user_id"]
    client_alert_id = payload["aid"]
    relay_path = beacon.coarse_relay_path(body.relay_path)
    delivery = repo.create_beacon_delivery(
        msg_id=header["msg_id"], packet_type=header["type"], user_id=owner_id, client_alert_id=client_alert_id,
        device_id=payload["dev"], hop_count=header["hop_count"], relay_path=relay_path,
        packet_created_at=datetime.fromtimestamp(header["created_at"], timezone.utc),
    )
    if delivery is None:
        return _answer(True, "replay", duplicate=True)
    if not _rate_ok(payload["dev"]):
        repo.delete_beacon_delivery(delivery["id"])
        return _answer(False, "rate_limited")
    try:
        with _alert_lock(owner_id, client_alert_id):
            return _deliver(owner_id, client_alert_id, header, payload, relay_path, delivery)
    except Exception:
        repo.delete_beacon_delivery(delivery["id"])
        raise


@router.get("/api/alerts/{alert_id}/beacon")
def alert_beacon(alert_id: UUID, user: CurrentUser = Depends(get_current_user)):
    if repo.get_alert_event(alert_id, user_id=user.id) is None:
        raise HTTPException(status_code=404, detail="alert not found")
    return [{"msg_id": d["msg_id"], "packet_type": d["packet_type"], "hop_count": d["hop_count"],
             "relay_path": d["relay_path"], "packet_created_at": d["packet_created_at"], "received_at": d["received_at"]}
            for d in repo.list_beacon_deliveries(alert_id)]
