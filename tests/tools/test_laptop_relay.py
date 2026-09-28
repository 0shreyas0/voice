import base64
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("beacon_laptop_relay", ROOT / "scripts" / "beacon_laptop_relay.py")
relay = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(relay)

VECTORS = json.loads((ROOT / "fixtures" / "beacon_envelope_vectors.json").read_text())["vectors"]


@pytest.mark.parametrize("vector", VECTORS, ids=lambda v: v["name"])
def test_decodes_typescript_envelopes(vector):
    packet, trail = relay.decode_envelope(base64.b64decode(vector["envelope_b64"]))
    assert packet == base64.b64decode(vector["packet_b64"])
    assert [h["relay"] for h in trail] == [h["relayId"] for h in vector["trail"]]
    assert [h["lat"] for h in trail] == [h["lat"] for h in vector["trail"]]
    assert [h["seen_at"] for h in trail] == [
        datetime.fromtimestamp(h["seenAt"], timezone.utc).isoformat() for h in vector["trail"]
    ]


@pytest.mark.parametrize("data", [b"", b"\x00\x05\x01", b"\x00\x01\xaa\x01"])
def test_rejects_bad_envelopes(data):
    with pytest.raises(ValueError):
        relay.decode_envelope(data)


def test_relay_path_appends_the_laptop():
    now = datetime(2026, 9, 28, 10, 0, tzinfo=timezone.utc)
    path = relay.relay_path([{"relay": "a1b2c3d4", "seen_at": "x", "lat": None, "lng": None}], "deadbeef", now)
    assert path[-1] == {"relay": "deadbeef", "seen_at": now.isoformat(), "lat": None, "lng": None}
    assert len(path) == 2
