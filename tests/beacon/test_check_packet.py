import time
from datetime import datetime, timezone

import pytest
from nacl.public import PrivateKey
from nacl.signing import SigningKey

from tests.beacon.helpers import build_packet
from user_backend.services import beacon

BACKEND = PrivateKey.generate()
SIGNER = SigningKey.generate()
USER_ID = "11111111-1111-4111-8111-111111111111"
DEVICE = {"user_id": USER_ID, "public_key": bytes(SIGNER.verify_key)}


def prepared(now: int, **kwargs):
    kwargs.setdefault("user_id", USER_ID)
    raw, _payload = build_packet(bytes(BACKEND.public_key), kwargs.pop("signer", SIGNER),
                                 created_at=kwargs.pop("created_at", now), **kwargs)
    header, ciphertext = beacon.parse_packet(raw)
    payload_bytes, signature = beacon.open_packet(ciphertext, bytes(BACKEND))
    return header, beacon.read_payload(payload_bytes), payload_bytes, signature


def check(parts, now, device=DEVICE, seen_before=False):
    header, payload, payload_bytes, signature = parts
    return beacon.check_beacon_packet(header, payload, payload_bytes, signature, device,
                                      datetime.fromtimestamp(now, timezone.utc), seen_before)


def test_valid_packet_is_accepted():
    now = int(time.time())
    assert check(prepared(now), now) == {"accept": True, "reason": "ok"}


def test_unknown_device():
    now = int(time.time())
    assert check(prepared(now), now, device=None)["reason"] == "unknown_device"


def test_device_owned_by_someone_else():
    now = int(time.time())
    assert check(prepared(now, user_id="someone-else"), now)["reason"] == "device_mismatch"


def test_signed_with_the_wrong_key():
    now = int(time.time())
    assert check(prepared(now, signer=SigningKey.generate()), now)["reason"] == "bad_signature"


def test_header_and_signed_payload_disagree():
    now = int(time.time())
    header, payload, payload_bytes, signature = prepared(now)
    assert check(({**header, "created_at": now - 10}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"
    assert check(({**header, "msg_id": "00" * 16}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"
    assert check(({**header, "type": "cancel"}, payload, payload_bytes, signature), now)["reason"] == "header_mismatch"


def test_hop_limit():
    now = int(time.time())
    assert check(prepared(now, ttl=3, hop_count=4), now)["reason"] == "hop_limit"
    assert check(prepared(now, ttl=3, hop_count=3), now)["reason"] == "ok"


def test_expiry():
    now = int(time.time())
    assert check(prepared(now, created_at=now - 1801), now)["reason"] == "expired"
    assert check(prepared(now, created_at=now - 1799), now)["reason"] == "ok"


def test_clock_skew_window():
    now = int(time.time())
    assert check(prepared(now, created_at=now + 200), now)["reason"] == "ok"
    assert check(prepared(now, created_at=now + 400), now)["reason"] == "expired"


def test_replay():
    now = int(time.time())
    assert check(prepared(now), now, seen_before=True)["reason"] == "replay"


def test_signals():
    assert beacon.beacon_signals({"r": "codeword"}) == {"codeword_used": True}
    assert beacon.beacon_signals({"r": "manual"}) == {"manual_trigger": True}
    assert beacon.beacon_signals({}) == {"manual_trigger": True}


@pytest.mark.parametrize("lat,lng", [("19", "72"), (float("nan"), 72.0), (91.0, 72.0), (19.0, 181.0), (True, 72.0), (None, 72.0)])
def test_payload_location_rejects_bad_values(lat, lng):
    assert beacon.payload_location({"lat": lat, "lng": lng}) == (None, None)


def test_payload_location_accepts_real_values():
    assert beacon.payload_location({"lat": 19.0176, "lng": 72}) == (19.0176, 72.0)


def test_coarse_relay_path_tolerates_junk_and_caps_hops():
    hops = [{"relay": 5, "seen_at": 12, "lat": 91, "lng": -181}, "junk", None, {"seen_at": "2026-09-28T10:00:00Z"}]
    hops += [{"relay": "ok", "seen_at": "2026-09-28T10:00:01+00:00", "lat": 1.234, "lng": 5.678}] * 20
    cleaned = beacon.coarse_relay_path(hops)
    assert len(cleaned) == 16
    assert cleaned[0] == {"relay": "5", "seen_at": None, "lat": None, "lng": None}
    assert cleaned[1] == {"relay": "", "seen_at": "2026-09-28T10:00:00Z", "lat": None, "lng": None}
    assert cleaned[2] == {"relay": "ok", "seen_at": "2026-09-28T10:00:01+00:00", "lat": 1.23, "lng": 5.68}


def test_coarse_relay_path():
    hops = [{"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.017612, "lng": 72.856234},
            {"relay": "x" * 40, "seen_at": "2026-09-28T10:00:05Z", "lat": None, "lng": None}]
    assert beacon.coarse_relay_path(hops) == [
        {"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.02, "lng": 72.86},
        {"relay": "x" * 16, "seen_at": "2026-09-28T10:00:05Z", "lat": None, "lng": None},
    ]
