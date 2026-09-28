import json
import math
import struct
from datetime import datetime

from nacl.exceptions import BadSignatureError, CryptoError
from nacl.public import PrivateKey, SealedBox
from nacl.signing import VerifyKey

BEACON_VERSION = 1
HEADER_BYTES = 24
MAX_PACKET_BYTES = 512
SIGNATURE_BYTES = 64
MAX_AGE_SECONDS = 1800
MAX_FUTURE_SKEW_SECONDS = 300
MAX_ALERT_ID_CHARS = 64
MAX_RELAY_HOPS = 16
TYPES = {1: "sos", 2: "cancel"}
_HEADER = struct.Struct(">BB16sIBB")


class PacketError(ValueError):
    pass


def parse_packet(raw: bytes) -> tuple[dict, bytes]:
    if len(raw) <= HEADER_BYTES:
        raise PacketError("truncated packet")
    if len(raw) > MAX_PACKET_BYTES:
        raise PacketError("packet too large")
    version, type_code, msg_id, created_at, ttl, hop_count = _HEADER.unpack_from(raw)
    if version != BEACON_VERSION:
        raise PacketError(f"unsupported version {version}")
    if type_code not in TYPES:
        raise PacketError(f"unknown packet type {type_code}")
    header = {"version": version, "type": TYPES[type_code], "msg_id": msg_id.hex(), "created_at": created_at,
              "ttl": ttl, "hop_count": hop_count}
    return header, raw[HEADER_BYTES:]


def open_packet(ciphertext: bytes, backend_private_key: bytes) -> tuple[bytes, bytes]:
    try:
        plaintext = SealedBox(PrivateKey(backend_private_key)).decrypt(ciphertext)
    except CryptoError as exc:
        raise PacketError("cannot decrypt packet") from exc
    if len(plaintext) <= SIGNATURE_BYTES:
        raise PacketError("payload too short")
    return plaintext[:-SIGNATURE_BYTES], plaintext[-SIGNATURE_BYTES:]


def read_payload(payload_bytes: bytes) -> dict:
    try:
        payload = json.loads(payload_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PacketError("payload is not JSON") from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("dev"), str):
        raise PacketError("payload has no device id")
    alert_id = payload.get("aid")
    if not isinstance(alert_id, str) or not 0 < len(alert_id) <= MAX_ALERT_ID_CHARS:
        raise PacketError("payload has no alert id")
    return payload


def public_key_for(private_key: bytes) -> bytes:
    return bytes(PrivateKey(private_key).public_key)


def _verdict(reason: str) -> dict:
    return {"accept": reason == "ok", "reason": reason}


def _signature_valid(payload_bytes: bytes, signature: bytes, public_key: bytes) -> bool:
    try:
        VerifyKey(public_key).verify(payload_bytes, signature)
    except (BadSignatureError, ValueError, TypeError):
        return False
    return True


def check_beacon_packet(header: dict, payload: dict, payload_bytes: bytes, signature: bytes,
                        device: dict | None, now: datetime, seen_before: bool) -> dict:
    if device is None:
        return _verdict("unknown_device")
    if str(device["user_id"]) != payload.get("uid"):
        return _verdict("device_mismatch")
    if not _signature_valid(payload_bytes, signature, device["public_key"]):
        return _verdict("bad_signature")
    if (payload.get("mid") != header["msg_id"] or payload.get("ca") != header["created_at"]
            or payload.get("t") != header["type"]):
        return _verdict("header_mismatch")
    if header["hop_count"] > header["ttl"]:
        return _verdict("hop_limit")
    age = now.timestamp() - header["created_at"]
    if age > MAX_AGE_SECONDS or age < -MAX_FUTURE_SKEW_SECONDS:
        return _verdict("expired")
    if seen_before:
        return _verdict("replay")
    return _verdict("ok")


def beacon_signals(payload: dict) -> dict:
    if payload.get("r") == "codeword":
        return {"codeword_used": True}
    return {"manual_trigger": True}


def _finite_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def payload_location(payload: dict) -> tuple[float | None, float | None]:
    lat, lng = payload.get("lat"), payload.get("lng")
    if _finite_number(lat) and _finite_number(lng) and -90 <= lat <= 90 and -180 <= lng <= 180:
        return float(lat), float(lng)
    return None, None


def _coarse(value, limit: float) -> float | None:
    return round(float(value), 2) if _finite_number(value) and -limit <= value <= limit else None


def _timestamp(value) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return value


def coarse_relay_path(hops: list) -> list[dict]:
    cleaned = []
    for hop in hops:
        if not isinstance(hop, dict):
            continue
        relay = hop.get("relay")
        cleaned.append({"relay": "" if relay is None else str(relay)[:16], "seen_at": _timestamp(hop.get("seen_at")),
                        "lat": _coarse(hop.get("lat"), 90), "lng": _coarse(hop.get("lng"), 180)})
        if len(cleaned) == MAX_RELAY_HOPS:
            break
    return cleaned
