import base64
import json
import struct
import time
from pathlib import Path

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey, VerifyKey

from tests.beacon.helpers import build_packet
from user_backend.services import beacon

VECTORS = json.loads((Path(__file__).resolve().parents[2] / "fixtures" / "beacon_vectors.json").read_text())
BACKEND_SECRET = base64.b64decode(VECTORS["backend_secret_key_b64"])
DEVICE_PUBLIC = base64.b64decode(VECTORS["device_public_key_b64"])


@pytest.mark.parametrize("vector", VECTORS["vectors"], ids=lambda v: v["name"])
def test_typescript_vectors_open_and_verify(vector):
    header, ciphertext = beacon.parse_packet(base64.b64decode(vector["packet_b64"]))
    payload_bytes, signature = beacon.open_packet(ciphertext, BACKEND_SECRET)
    VerifyKey(DEVICE_PUBLIC).verify(payload_bytes, signature)
    payload = beacon.read_payload(payload_bytes)
    assert payload == vector["expected_payload"]
    assert header["msg_id"] == payload["mid"]
    assert header["created_at"] == payload["ca"]
    assert header["type"] == payload["t"]


def test_public_key_matches_vectors():
    assert beacon.public_key_for(BACKEND_SECRET) == base64.b64decode(VECTORS["backend_public_key_b64"])


def test_python_built_packet_round_trips():
    backend = PrivateKey.generate()
    raw, payload = build_packet(bytes(backend.public_key), SigningKey.generate(), created_at=int(time.time()))
    header, ciphertext = beacon.parse_packet(raw)
    payload_bytes, _signature = beacon.open_packet(ciphertext, bytes(backend))
    assert beacon.read_payload(payload_bytes) == payload
    assert header["hop_count"] == 0 and header["ttl"] == 6


def test_tampered_ciphertext_cannot_be_opened():
    header, ciphertext = beacon.parse_packet(base64.b64decode(VECTORS["vectors"][0]["packet_b64"]))
    broken = bytearray(ciphertext)
    broken[-1] ^= 1
    with pytest.raises(beacon.PacketError):
        beacon.open_packet(bytes(broken), BACKEND_SECRET)


def test_wrong_backend_key_cannot_open():
    _header, ciphertext = beacon.parse_packet(base64.b64decode(VECTORS["vectors"][0]["packet_b64"]))
    with pytest.raises(beacon.PacketError):
        beacon.open_packet(ciphertext, bytes(PrivateKey.generate()))


@pytest.mark.parametrize("raw", [
    b"\x01" * beacon.HEADER_BYTES,
    b"\x01" * (beacon.MAX_PACKET_BYTES + 1),
    struct.pack(">BB16sIBB", 9, 1, b"\x00" * 16, 0, 6, 0) + b"x",
    struct.pack(">BB16sIBB", 1, 7, b"\x00" * 16, 0, 6, 0) + b"x",
], ids=["truncated", "too_large", "bad_version", "bad_type"])
def test_malformed_headers(raw):
    with pytest.raises(beacon.PacketError):
        beacon.parse_packet(raw)


@pytest.mark.parametrize("body", [
    b"\xff\xfe", b"[]", b'{"v":1}', b'{"dev":"d"}', b'{"dev":"d","aid":""}', b'{"dev":"d","aid":7}',
], ids=["not_utf8", "not_object", "no_device", "no_alert_id", "empty_alert_id", "numeric_alert_id"])
def test_bad_payload_json(body):
    with pytest.raises(beacon.PacketError):
        beacon.read_payload(body)
