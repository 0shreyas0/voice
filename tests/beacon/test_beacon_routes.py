import base64
import threading
import time
import uuid

from nacl.signing import SigningKey

from tests.beacon.helpers import build_packet
from tests.detection.conftest import wait_for
from user_backend import repo
from user_backend.auth import CurrentUser
from user_backend.routes import beacon as beacon_routes
from user_backend.services import alert_trigger
from user_backend.services.fusion_engine import fuse


def packet_b64(backend_key, device, **kwargs):
    kwargs.setdefault("created_at", int(time.time()))
    kwargs.setdefault("user_id", device["user"]["id"])
    kwargs.setdefault("device_id", device["id"])
    kwargs.setdefault("alert_id", str(uuid.uuid4()))
    raw, payload = build_packet(bytes(backend_key.public_key), kwargs.pop("signer", device["signer"]), **kwargs)
    return base64.b64encode(raw).decode(), payload


def relay(client, device, packet, path=None):
    return client.post("/api/beacon/relay", headers=device["user"]["headers"],
                       json={"packet_b64": packet, "relay_path": path or []})


PATH = [
    {"relay": "a1b2c3d4", "seen_at": "2026-09-28T10:00:00Z", "lat": 19.017612, "lng": 72.856234},
    {"relay": "e5f6a7b8", "seen_at": "2026-09-28T10:00:07Z", "lat": None, "lng": None},
]


def test_beacon_endpoints_503_without_key(client, protected_user, monkeypatch):
    monkeypatch.setenv("BEACON_PRIVATE_KEY", "")
    assert client.get("/api/beacon/public-key").status_code == 503
    monkeypatch.setenv("BEACON_PRIVATE_KEY", base64.b64encode(b"short").decode())
    assert client.get("/api/beacon/public-key").status_code == 503
    r = client.post("/api/beacon/relay", headers=protected_user["headers"], json={"packet_b64": "AAAA", "relay_path": []})
    assert r.status_code == 503
    assert client.get("/api/status", headers=protected_user["headers"]).status_code == 200


def test_public_key(client, backend_key):
    r = client.get("/api/beacon/public-key")
    assert r.status_code == 200
    assert base64.b64decode(r.json()["public_key"]) == bytes(backend_key.public_key)
    assert r.json()["version"] == 1


def test_register_device_rules(client, make_user, backend_key):
    alice, bob = make_user(), make_user()
    device_id = f"dev-{uuid.uuid4()}"
    key = base64.b64encode(bytes(SigningKey.generate().verify_key)).decode()
    assert client.post("/api/beacon/devices", headers=alice["headers"], json={"device_id": device_id, "public_key": key}).status_code == 201
    assert client.post("/api/beacon/devices", headers=bob["headers"], json={"device_id": device_id, "public_key": key}).status_code == 409
    bad = base64.b64encode(b"x" * 31).decode()
    assert client.post("/api/beacon/devices", headers=alice["headers"], json={"device_id": f"dev-{uuid.uuid4()}", "public_key": bad}).status_code == 422
    assert client.post("/api/beacon/devices", json={"device_id": device_id, "public_key": key}).status_code == 401


def test_sos_creates_confirmed_alert_and_dispatches(client, backend_key, device):
    packet, payload = packet_b64(backend_key, device, hop_count=2, reason="codeword")
    r = relay(client, device, packet, PATH)
    body = r.json()
    assert r.status_code == 200 and body["accepted"] and not body["duplicate"], body
    alert_id = body["alert_event_id"]
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["used_fallback_template"] for d in rows)
    alert = repo.get_alert_event(alert_id)
    assert alert["resolution"] == "confirmed" and alert["resolution_method"] == "beacon_link"
    breakdown = alert["confidence_breakdown"]
    assert breakdown["source"] == "beacon_link" and breakdown["reason"] == "codeword"
    assert breakdown["beacon"]["hop_count"] == 2
    assert (alert["location_lat"], alert["location_lng"]) == (payload["lat"], payload["lng"])
    history = client.get(f"/api/alerts/{alert_id}/beacon", headers=device["user"]["headers"]).json()
    assert len(history) == 1 and history[0]["hop_count"] == 2


def test_relay_path_is_coarsened_and_capped(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device)
    alert_id = relay(client, device, packet, PATH).json()["alert_event_id"]
    stored = repo.list_beacon_deliveries(alert_id)[0]["relay_path"]
    assert stored[0]["lat"] == 19.02 and stored[0]["lng"] == 72.86


def test_bad_relay_trail_never_blocks_delivery(client, backend_key, device):
    junk = [{"relay": "r" * 40, "seen_at": "not a time", "lat": 300, "lng": "x"}, "not a hop", None] + [PATH[1]] * 20
    packet, _ = packet_b64(backend_key, device)
    body = relay(client, device, packet, junk).json()
    assert body["accepted"] and body["alert_event_id"], body
    stored = repo.list_beacon_deliveries(body["alert_event_id"])[0]["relay_path"]
    assert len(stored) == 16
    assert stored[0] == {"relay": "r" * 16, "seen_at": None, "lat": None, "lng": None}


def test_failed_alert_start_can_be_retried(client, backend_key, device, monkeypatch):
    real_start = beacon_routes._start_beacon_alert
    calls = []

    def flaky(*args, **kwargs):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("redis blip")
        return real_start(*args, **kwargs)

    monkeypatch.setattr(beacon_routes, "_start_beacon_alert", flaky)
    packet, _ = packet_b64(backend_key, device)
    try:
        relay(client, device, packet)
    except RuntimeError:
        pass
    retry = relay(client, device, packet).json()
    assert retry["accepted"] and not retry["duplicate"] and retry["alert_event_id"], retry


def slowed(monkeypatch, name, seconds=0.3):
    real = getattr(repo, name)

    def slow(*args, **kwargs):
        result = real(*args, **kwargs)
        time.sleep(seconds)
        return result

    monkeypatch.setattr(repo, name, slow)


def test_many_concurrent_duplicates_are_never_rate_limited(client, backend_key, device, monkeypatch):
    slowed(monkeypatch, "beacon_msg_seen")
    packet, _ = packet_b64(backend_key, device)
    caller = CurrentUser(id=device["user"]["id"], email="relay@test.dev", name="Relay", scope="full")
    results = []

    def upload():
        results.append(beacon_routes.relay(beacon_routes.RelayIn(packet_b64=packet), user=caller))

    threads = [threading.Thread(target=upload) for _ in range(15)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert [r["reason"] for r in results].count("rate_limited") == 0
    assert len([r for r in results if not r["duplicate"]]) == 1
    fresh = relay(client, device, packet_b64(backend_key, device)[0]).json()
    assert fresh["accepted"] and fresh["reason"] == "ok"


def test_concurrent_packets_for_one_phone_alert_make_one_alert(client, backend_key, device, monkeypatch):
    real_find = repo.find_beacon_alert_id
    delays = iter([0.05] + [0.8] * 10)

    def staggered_find(*args, **kwargs):
        result = real_find(*args, **kwargs)
        time.sleep(next(delays))
        return result

    real_send = alert_trigger.dispatch_to_contact

    def slow_send(*args, **kwargs):
        time.sleep(1.5)
        return real_send(*args, **kwargs)

    monkeypatch.setattr(repo, "find_beacon_alert_id", staggered_find)
    monkeypatch.setattr(alert_trigger, "dispatch_to_contact", slow_send)
    alert_id = str(uuid.uuid4())
    packets = [packet_b64(backend_key, device, alert_id=alert_id)[0] for _ in range(2)]
    caller = CurrentUser(id=device["user"]["id"], email="relay@test.dev", name="Relay", scope="full")
    results = []

    def upload(p):
        results.append(beacon_routes.relay(beacon_routes.RelayIn(packet_b64=p), user=caller))

    threads = [threading.Thread(target=upload, args=(p,)) for p in packets]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert all(r["accepted"] for r in results), results
    assert len({r["alert_event_id"] for r in results}) == 1


def test_demo_packet_never_touches_a_real_pending_alert(client, backend_key, device, monkeypatch):
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "60")
    real = alert_trigger.handle_trigger(device["user"]["id"], fuse({"manual_trigger": True}, "medium"))
    body = relay(client, device, packet_b64(backend_key, device, test=True)[0]).json()
    assert body["accepted"] and body["reason"] == "busy" and body["alert_event_id"] is None
    assert repo.get_alert_event(real["alert_event_id"])["resolved_at"] is None
    alert_trigger.resolve(real["alert_event_id"], "cancelled")


def test_missing_alert_id_is_malformed(client, backend_key, device):
    for bad in (None, "", 7, "a" * 65):
        packet, _ = packet_b64(backend_key, device, overrides={"aid": bad})
        assert relay(client, device, packet).json()["reason"] == "malformed"


def test_duplicate_msg_id(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device)
    first = relay(client, device, packet).json()
    second = relay(client, device, packet).json()
    assert first["accepted"] and not first["duplicate"]
    assert second["accepted"] and second["duplicate"] and second["alert_event_id"] is None


def test_concurrent_duplicate_uploads_make_one_alert(client, backend_key, device):
    packet, payload = packet_b64(backend_key, device)
    caller = CurrentUser(id=device["user"]["id"], email="relay@test.dev", name="Relay", scope="full")
    results = []

    def upload():
        results.append(beacon_routes.relay(beacon_routes.RelayIn(packet_b64=packet), user=caller))

    threads = [threading.Thread(target=upload) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    fresh = [r for r in results if not r["duplicate"]]
    assert len(fresh) == 1
    alert_id = repo.find_beacon_alert_id(device["user"]["id"], payload["aid"])
    assert alert_id is not None


def test_second_packet_for_same_phone_alert_makes_no_new_alert(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    first = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    second = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    assert second["accepted"] and not second["duplicate"]
    assert second["alert_event_id"] == first["alert_event_id"]


def test_cancel_before_sos_blocks_the_alert(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    cancel = relay(client, device, packet_b64(backend_key, device, type_="cancel", alert_id=alert_id)[0]).json()
    assert cancel["accepted"] and cancel["reason"] == "ok"
    sos = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    assert sos["accepted"] and sos["reason"] == "cancelled_before_delivery" and sos["alert_event_id"] is None


def test_cancel_after_sos_reports_already_dispatched(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    sos = relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()
    cancel = relay(client, device, packet_b64(backend_key, device, type_="cancel", alert_id=alert_id)[0]).json()
    assert cancel["reason"] == "already_dispatched" and cancel["alert_event_id"] == sos["alert_event_id"]


def test_rejections(client, backend_key, device):
    now = int(time.time())
    expired = relay(client, device, packet_b64(backend_key, device, created_at=now - 3600)[0]).json()
    assert expired == {"accepted": False, "duplicate": False, "reason": "expired", "alert_event_id": None}
    forged = relay(client, device, packet_b64(backend_key, device, signer=SigningKey.generate())[0]).json()
    assert forged["reason"] == "bad_signature"
    other_user = relay(client, device, packet_b64(backend_key, device, user_id=str(uuid.uuid4()))[0]).json()
    assert other_user["reason"] == "device_mismatch"
    unknown = relay(client, device, packet_b64(backend_key, device, device_id="never-registered")[0]).json()
    assert unknown["reason"] == "unknown_device"
    assert relay(client, device, "not base64!!").json()["reason"] == "malformed"


def test_rate_limit_counts_only_fresh_packets(client, backend_key, device):
    alert_id = str(uuid.uuid4())
    packet, _ = packet_b64(backend_key, device, alert_id=alert_id)
    for _ in range(12):
        relay(client, device, packet)
    reasons = [relay(client, device, packet_b64(backend_key, device, alert_id=alert_id)[0]).json()["reason"] for _ in range(10)]
    assert reasons.count("rate_limited") == 1 and reasons[-1] == "rate_limited"


def test_bad_location_still_alerts(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device, overrides={"lat": "nowhere", "lng": 999})
    alert_id = relay(client, device, packet).json()["alert_event_id"]
    alert = repo.get_alert_event(alert_id)
    assert alert is not None and alert["location_lat"] is None and alert["location_lng"] is None


def test_test_packet_makes_test_alert(client, backend_key, device):
    packet, _ = packet_b64(backend_key, device, test=True)
    alert_id = relay(client, device, packet).json()["alert_event_id"]
    assert repo.get_alert_event(alert_id)["is_test"] is True
    rows = wait_for(lambda: len(repo.list_dispatches(alert_id)) == 2 and repo.list_dispatches(alert_id), timeout=10)
    assert all(d["message_sent"].startswith("[TEST] Beacon Link demo") for d in rows)


def test_beacon_history_is_owner_only(client, backend_key, device, make_user):
    alert_id = relay(client, device, packet_b64(backend_key, device)[0]).json()["alert_event_id"]
    stranger = make_user()
    assert client.get(f"/api/alerts/{alert_id}/beacon", headers=stranger["headers"]).status_code == 404
