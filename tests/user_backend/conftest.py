"""Shared fixtures. Tests hit the real dev Postgres/Redis with uniquely-named data (never truncate)."""
import uuid

import pytest
from fastapi.testclient import TestClient

from user_backend.config import get_settings
from user_backend.main import app

PASSWORD = "password-123"


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def make_user(client):
    """Sign up a fresh user; returns {id, email, password, token, headers}."""

    def _make(name: str = "Test User") -> dict:
        email = f"{uuid.uuid4()}@test.dev"
        r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": name})
        assert r.status_code == 201, r.text
        token = r.json()["access_token"]
        return {
            "id": r.json()["user"]["id"],
            "email": email,
            "password": PASSWORD,
            "token": token,
            "headers": {"Authorization": f"Bearer {token}"},
        }

    return _make


@pytest.fixture
def user(make_user):
    return make_user()


@pytest.fixture
def internal_headers():
    return {"X-Internal-Key": get_settings().internal_api_key}


def unique_phone() -> str:
    # NANP reserves 555-0100..0199 for fiction, so these never reach a real phone even if real SMS is on.
    n = uuid.uuid4().int
    return f"+1{201 + n % 789}55501{n // 789 % 100:02d}"
