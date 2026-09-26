"""F.8 — per-dependency health; a dead dependency flips to unhealthy within the poll interval.

Outages are simulated by pointing the checker at a closed port (never by stopping shared containers).
"""
import threading
import time

import pytest

from admin_backend.main import _every
from admin_backend.services import monitoring

CLOSED_PORT_URLS = {
    "postgres": ("ADMIN_DATABASE_URL", "postgresql://nobody:nobody@127.0.0.1:1/nothing"),
    "redis": ("ADMIN_REDIS_URL", "redis://127.0.0.1:1/0"),
    "queue": ("ALERT_QUEUE_URL", "redis://127.0.0.1:1/0"),
}


@pytest.fixture(autouse=True)
def fresh_cache():
    monitoring._cache.clear()
    yield
    monitoring._cache.clear()


def test_aggregate_and_components_healthy(client):
    body = client.get("/health").json()
    assert body["status"] == "healthy"
    assert set(body["components"]) == {"postgres", "redis", "queue", "twilio"}
    for name in ("postgres", "redis", "queue"):
        component = client.get(f"/health/{name}").json()
        assert component["status"] == "healthy", component
        assert component["checked_at"] and component["detail"]
    assert client.get("/health/twilio").json()["status"] in ("healthy", "unconfigured")
    assert client.get("/health/push").status_code == 422  # push was removed
    assert client.get("/health/nope").status_code == 422


@pytest.mark.parametrize("component", sorted(CLOSED_PORT_URLS))
def test_dead_dependency_flips_unhealthy_within_poll_interval(client, monkeypatch, component):
    interval = 1
    monkeypatch.setenv("HEALTH_POLL_INTERVAL_SECONDS", str(interval))
    stop = threading.Event()
    poller = _every(stop, interval, monitoring.poll_all)  # the same poller main.py runs
    poller.start()
    try:
        assert client.get(f"/health/{component}").json()["status"] == "healthy"

        env_var, dead_url = CLOSED_PORT_URLS[component]
        monkeypatch.setenv(env_var, dead_url)
        started = time.monotonic()
        # one poll interval + one check timeout, plus 1s slack for request overhead
        deadline = started + interval + monitoring.TIMEOUT_SECONDS + 1
        status = "healthy"
        while time.monotonic() < deadline and status != "unhealthy":
            status = client.get(f"/health/{component}").json()["status"]
            time.sleep(0.1)

        assert status == "unhealthy", f"still {status} after {time.monotonic() - started:.1f}s"
        assert client.get("/health").json()["status"] == "unhealthy"
    finally:
        stop.set()
        poller.join(timeout=5)
