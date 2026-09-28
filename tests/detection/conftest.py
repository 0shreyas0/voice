"""Fixtures for the detection calling-layer / route tests (real dev Postgres + Redis, unique data)."""
import threading
import time
import uuid
from urllib.parse import urlsplit, urlunsplit

import pytest
import redis
from fastapi.testclient import TestClient

from user_backend import repo
from user_backend.config import get_settings
from user_backend.main import app
from user_backend.services import alert_trigger

PASSWORD = "password-123"
CODEWORD = "purple elephant"
CANCELWORD = "all clear now"


def unique_phone() -> str:
    # NANP reserves 555-0100..0199 for fiction, so these never reach a real phone even if real SMS is on.
    n = uuid.uuid4().int
    return f"+1{201 + n % 789}55501{n // 789 % 100:02d}"


def wait_for(predicate, timeout: float = 5.0, interval: float = 0.05):
    """Poll until predicate() is truthy; return its value or fail."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(interval)
    pytest.fail(f"condition not met within {timeout}s")


@pytest.fixture(scope="module")
def client():
    # Startup recovery off: parallel TestClient startups must not re-arm each other's alerts.
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("ALERT_RECOVERY_ON_STARTUP", "false")
        with TestClient(app) as c:
            yield c


@pytest.fixture
def internal_headers():
    return {"X-Internal-Key": get_settings().internal_api_key}


@pytest.fixture
def detection_env(monkeypatch):
    """Short countdown, agents off, dry-run SMS, unique queue stream. Cleans up timers, threads, stream."""
    stream = f"silentsignal:test:{uuid.uuid4()}"
    monkeypatch.setenv("CANCEL_WINDOW_SECONDS", "1")
    monkeypatch.setenv("LIAISON_ENABLED", "false")
    monkeypatch.setenv("REVIEW_ENABLED", "false")
    monkeypatch.setenv("SMS_DRY_RUN", "true")
    monkeypatch.setenv("ALERT_QUEUE_STREAM", stream)
    r = redis.Redis.from_url(get_settings().alert_queue_url, decode_responses=True,
                             socket_timeout=3, socket_connect_timeout=3)
    yield {"stream": stream, "redis": r}
    with alert_trigger._lock:
        timers = list(alert_trigger._timers.values())
        alert_trigger._timers.clear()
    for timer in timers:
        timer.cancel()
    alert_trigger._publish_queue.join()  # queue events of this test are sent before the stream is deleted
    for thread in threading.enumerate():
        if thread.name == alert_trigger.BACKGROUND_THREAD_NAME:
            thread.join(10)
    r.delete(stream)
    r.close()


@pytest.fixture
def isolated_redis(monkeypatch):
    """Point alert_trigger's Redis at DB 15 so recovery scans only see this test's keys."""
    parts = urlsplit(get_settings().redis_url)
    r = redis.Redis.from_url(urlunsplit(parts._replace(path="/15")), decode_responses=True,
                             socket_timeout=3, socket_connect_timeout=3)
    monkeypatch.setattr(alert_trigger, "get_redis", lambda: r)
    yield r
    for key in r.scan_iter(match="ss:*"):
        r.delete(key)
    r.close()


@pytest.fixture
def make_user(client, detection_env):
    """Sign up a fresh user; deletes the user's detection Redis keys afterwards."""
    created = []

    def _make(name: str = "Detect User") -> dict:
        email = f"{uuid.uuid4()}@test.dev"
        r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": name})
        assert r.status_code == 201, r.text
        token = r.json()["access_token"]
        user = {"id": r.json()["user"]["id"], "name": name, "token": token,
                "headers": {"Authorization": f"Bearer {token}"}}
        created.append(user["id"])
        return user

    yield _make
    r = detection_env["redis"]
    for user_id in created:
        r.delete(alert_trigger.protection_key(user_id), alert_trigger.pending_key(user_id),
                 alert_trigger.active_key(user_id))


@pytest.fixture
def protected_user(client, make_user):
    """User with two contacts, codeword + cancel word set, and an active protection session."""
    user = make_user()
    user["contacts"] = []
    for name, role in (("Priya", "primary"), ("Sam", "secondary")):
        r = client.post("/api/contacts", headers=user["headers"],
                        json={"name": name, "phone": unique_phone(), "role": role})
        assert r.status_code == 201, r.text
        contact = r.json()
        repo.verify_contact(user["id"], contact["id"])
        user["contacts"].append({**contact, "is_verified": True})
    for kind, phrase in (("codeword", CODEWORD), ("cancelword", CANCELWORD)):
        r = client.put(f"/api/config/{kind}", headers=user["headers"], json={"phrase": phrase})
        assert r.status_code == 200, r.text
    r = client.post("/api/detection/session/start", headers=user["headers"])
    assert r.status_code == 200, r.text
    return user
