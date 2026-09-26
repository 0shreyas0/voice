"""B.1–B.3 — signup, login, auth dependency."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from user_backend import repo
from user_backend.auth import get_current_user, get_user_or_internal
from user_backend.config import get_settings

from .conftest import PASSWORD


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ── B.1 signup ───────────────────────────────────────────────────


def test_signup_returns_token_user_and_creates_default_config(client):
    email = f"{uuid.uuid4()}@test.dev"
    r = client.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": "Asha"})
    assert r.status_code == 201
    body = r.json()
    assert body["token_type"] == "bearer" and body["access_token"]
    assert body["user"]["email"] == email and body["user"]["name"] == "Asha"
    uuid.UUID(body["user"]["id"])
    config = repo.get_safety_config(body["user"]["id"])
    assert config is not None and config["sensitivity_level"] == "medium"
    assert config["codeword"] is None and config["cancelword"] is None


def test_signup_duplicate_email_rejected(client, user):
    r = client.post("/api/auth/signup", json={"email": user["email"], "password": PASSWORD, "name": "Dup"})
    assert r.status_code == 409
    r = client.post("/api/auth/signup", json={"email": user["email"].upper(), "password": PASSWORD, "name": "Dup"})
    assert r.status_code == 409


def test_signup_validation(client):
    email = f"{uuid.uuid4()}@test.dev"
    assert client.post("/api/auth/signup", json={"email": email, "password": "short", "name": "A"}).status_code == 422
    assert client.post("/api/auth/signup", json={"email": "not-an-email", "password": PASSWORD, "name": "A"}).status_code == 422
    assert client.post("/api/auth/signup", json={"email": email, "password": PASSWORD, "name": "  "}).status_code == 422


# ── B.2 login ────────────────────────────────────────────────────


def test_login_returns_working_token(client, user):
    r = client.post("/api/auth/login", json={"email": user["email"], "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer" and body["user"]["id"] == user["id"]
    assert client.get("/api/auth/me", headers=bearer(body["access_token"])).status_code == 200


def test_login_wrong_password_rejected(client, user):
    r = client.post("/api/auth/login", json={"email": user["email"], "password": "wrong-password"})
    assert r.status_code == 401


def test_login_unknown_email_rejected(client):
    r = client.post("/api/auth/login", json={"email": f"{uuid.uuid4()}@test.dev", "password": PASSWORD})
    assert r.status_code == 401


def test_seed_user_can_log_in(client):
    r = client.post("/api/auth/login", json={"email": "demo@silentsignal.dev", "password": "demo-password-123"})
    assert r.status_code == 200


# ── B.3 auth dependency ──────────────────────────────────────────


def test_no_token_401(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/contacts").status_code == 401
    assert client.post("/api/contacts", json={"name": "X", "phone": "+15555550199"}).status_code == 401


def test_garbage_token_401(client):
    assert client.get("/api/auth/me", headers=bearer("garbage.token.value")).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Token abc"}).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer "}).status_code == 401


def test_valid_token_passes(client, user):
    r = client.get("/api/auth/me", headers=user["headers"])
    assert r.status_code == 200
    assert r.json() == {"id": user["id"], "email": user["email"], "name": "Test User"}


def test_expired_token_401(client, user):
    claims = jwt.decode(user["token"], options={"verify_signature": False})
    claims["exp"] = datetime.now(timezone.utc) - timedelta(minutes=1)
    expired = jwt.encode(claims, get_settings().jwt_secret, algorithm="HS256")
    assert client.get("/api/auth/me", headers=bearer(expired)).status_code == 401


def test_validly_signed_token_without_session_row_401(client, user):
    claims = {"sub": user["id"], "sid": str(uuid.uuid4()), "scope": "full", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}
    forged = jwt.encode(claims, get_settings().jwt_secret, algorithm="HS256")
    assert client.get("/api/auth/me", headers=bearer(forged)).status_code == 401


def test_token_signed_with_wrong_secret_401(client, user):
    claims = jwt.decode(user["token"], options={"verify_signature": False})
    forged = jwt.encode(claims, "not-the-secret-" * 4, algorithm="HS256")
    assert client.get("/api/auth/me", headers=bearer(forged)).status_code == 401


# ── get_user_or_internal (used by AGENT-DETECTION's resolve endpoint) ──


def test_get_user_or_internal(user, internal_headers):
    probe = FastAPI()

    @probe.post("/probe")
    def _probe(caller=Depends(get_user_or_internal)):
        return {"user_id": caller.id if caller else None}

    @probe.post("/user-only")
    def _user_only(caller=Depends(get_current_user)):
        return {"user_id": caller.id}

    c = TestClient(probe)
    assert c.post("/probe", headers=internal_headers).json() == {"user_id": None}
    assert c.post("/probe", headers=user["headers"]).json() == {"user_id": user["id"]}
    assert c.post("/probe").status_code == 401
    assert c.post("/probe", headers={"X-Internal-Key": "wrong"}).status_code == 401
    assert c.post("/user-only", headers=internal_headers).status_code == 401
