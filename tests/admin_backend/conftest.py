import os

os.environ["ADMIN_BACKGROUND_JOBS"] = "false"  # deterministic tests: no consumer/sweep/rollup/poller threads

import uuid  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from admin_backend.db.database import get_queue_redis  # noqa: E402
from admin_backend.main import app  # noqa: E402
from tests.admin_backend.helpers import SEED, login  # noqa: E402


@pytest.fixture(scope="session")
def client():
    return TestClient(app)


@pytest.fixture(scope="session")
def sessions(client):
    """role -> login response ({access_token, token_type, admin}) for the seeded accounts."""
    return {role: login(client, email, password) for role, (email, password) in SEED.items()}


@pytest.fixture(scope="session")
def tokens(sessions):
    return {role: s["access_token"] for role, s in sessions.items()}


@pytest.fixture
def stream(monkeypatch):
    """A private queue stream so tests never touch the real one the detection agent publishes to."""
    name = f"silentsignal:test:{uuid.uuid4()}"
    monkeypatch.setenv("ALERT_QUEUE_STREAM", name)
    yield name
    get_queue_redis().delete(name)
