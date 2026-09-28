import os
import uuid
from datetime import datetime, timezone

from user_backend import repo


def new_user() -> dict:
    return repo.create_user(f"{uuid.uuid4()}@test.dev", "x", "Beacon Repo")


def test_device_key_upsert_and_ownership():
    alice, bob = new_user(), new_user()
    device_id = f"dev-{uuid.uuid4()}"
    first = repo.upsert_device_key(alice["id"], device_id, "a" * 44)
    assert first["public_key"] == "a" * 44
    assert repo.upsert_device_key(alice["id"], device_id, "b" * 44)["public_key"] == "b" * 44
    assert repo.upsert_device_key(bob["id"], device_id, "c" * 44) is None
    stored = repo.get_device_key(device_id)
    assert stored["user_id"] == alice["id"] and stored["public_key"] == "b" * 44
    assert repo.get_device_key(f"dev-{uuid.uuid4()}") is None


def test_deliveries_dedup_and_lookup():
    user = new_user()
    alert = repo.create_alert_event(user["id"])
    client_alert_id = str(uuid.uuid4())
    msg_id = os.urandom(16).hex()
    common = dict(user_id=user["id"], client_alert_id=client_alert_id, device_id="dev", hop_count=2,
                  relay_path=[{"relay": "r1", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.02, "lng": 72.86}],
                  packet_created_at=datetime.now(timezone.utc))
    row = repo.create_beacon_delivery(msg_id=msg_id, packet_type="sos", **common)
    assert row is not None
    assert repo.beacon_msg_seen(msg_id)
    assert repo.create_beacon_delivery(msg_id=msg_id, packet_type="sos", **common) is None
    assert repo.find_beacon_alert_id(user["id"], client_alert_id) is None
    repo.set_beacon_delivery_alert(row["id"], alert["id"])
    assert repo.find_beacon_alert_id(user["id"], client_alert_id) == alert["id"]
    assert not repo.beacon_cancel_seen(user["id"], client_alert_id)
    repo.create_beacon_delivery(msg_id=os.urandom(16).hex(), packet_type="cancel", **common)
    assert repo.beacon_cancel_seen(user["id"], client_alert_id)
    deliveries = repo.list_beacon_deliveries(alert["id"])
    assert [d["msg_id"] for d in deliveries] == [msg_id]
    assert deliveries[0]["relay_path"][0]["relay"] == "r1"
