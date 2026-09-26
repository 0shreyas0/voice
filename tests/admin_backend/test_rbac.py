"""F.1 — admin auth + RBAC."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from admin_backend.config import get_settings
from tests.admin_backend.helpers import auth, login

RANDOM_ID = str(uuid.uuid4())


def test_login_returns_token_and_admin(client):
    body = login(client, "operator@silentsignal.dev", "operator-password-123")
    assert body["token_type"] == "bearer"
    assert body["admin"]["email"] == "operator@silentsignal.dev"
    assert body["admin"]["role"] == "operator"
    claims = jwt.decode(body["access_token"], get_settings().jwt_secret, algorithms=["HS256"])
    assert claims["sub"] == body["admin"]["id"] and claims["role"] == "operator" and "exp" in claims


@pytest.mark.parametrize("email,password", [
    ("operator@silentsignal.dev", "wrong-password"),
    ("nobody@silentsignal.dev", "operator-password-123"),
    ("system@silentsignal.internal", "!disabled"),  # audit actor can never log in
])
def test_bad_credentials_401(client, email, password):
    assert client.post("/admin/auth/login", json={"email": email, "password": password}).status_code == 401


def test_me(client, tokens):
    response = client.get("/admin/auth/me", headers=auth(tokens["admin"]))
    assert response.status_code == 200
    assert response.json()["role"] == "admin"


def _token(secret: str, exp_delta: timedelta, sub: str) -> str:
    return jwt.encode({"sub": sub, "role": "super_admin", "exp": datetime.now(timezone.utc) + exp_delta}, secret, algorithm="HS256")


def test_missing_or_invalid_token_401(client, sessions):
    sub = sessions["super_admin"]["admin"]["id"]
    secret = get_settings().jwt_secret
    bad_headers = [
        {},
        {"Authorization": "Bearer"},
        {"Authorization": "Basic abc"},
        auth("not-a-jwt"),
        auth(_token("a-different-secret-that-is-long-enough-for-hs256", timedelta(minutes=5), sub)),
        auth(_token(secret, timedelta(minutes=-5), sub)),  # expired
        auth(_token(secret, timedelta(minutes=5), RANDOM_ID)),  # unknown account
    ]
    for headers in bad_headers:
        assert client.get("/admin/auth/me", headers=headers).status_code == 401, headers


def test_operator_token_on_super_admin_route_403(client, tokens):
    assert client.get("/admin/accounts", headers=auth(tokens["operator"])).status_code == 403
    payload = {"email": f"{uuid.uuid4()}@test.dev", "password": "password-123", "role": "admin"}
    assert client.post("/admin/accounts", json=payload, headers=auth(tokens["operator"])).status_code == 403


def test_admin_token_on_super_admin_route_403(client, tokens):
    assert client.get("/admin/accounts", headers=auth(tokens["admin"])).status_code == 403


ADMIN_ONLY = [
    ("patch", f"/admin/alerts/{RANDOM_ID}/status", {"status": "closed"}),
    ("patch", f"/admin/alerts/{RANDOM_ID}/assign", {"operator_id": RANDOM_ID}),
    ("post", "/admin/routing-rules", {"name": "x", "rule_type": "assign_available_operator", "config": {}}),
    ("put", f"/admin/routing-rules/{RANDOM_ID}", {"name": "x"}),
    ("delete", f"/admin/routing-rules/{RANDOM_ID}", None),
    ("post", "/admin/analytics/rollup", {}),
    ("get", "/admin/audit", None),
]


@pytest.mark.parametrize("method,path,body", ADMIN_ONLY)
def test_operator_token_on_admin_routes_403(client, tokens, method, path, body):
    kwargs = {"headers": auth(tokens["operator"])}
    if body is not None:
        kwargs["json"] = body
    assert client.request(method.upper(), path, **kwargs).status_code == 403


@pytest.mark.parametrize("path", ["/admin/alerts", "/admin/routing-rules", "/admin/analytics/daily", "/admin/auth/me"])
def test_operator_can_read(client, tokens, path):
    assert client.get(path, headers=auth(tokens["operator"])).status_code == 200


def test_super_admin_creates_account_that_can_log_in(client, tokens):
    email = f"{uuid.uuid4()}@test.dev"
    payload = {"email": email, "password": "password-123", "role": "admin"}
    created = client.post("/admin/accounts", json=payload, headers=auth(tokens["super_admin"]))
    assert created.status_code == 201, created.text
    assert created.json()["email"] == email and created.json()["role"] == "admin"
    assert "password_hash" not in created.json()

    assert login(client, email, "password-123")["admin"]["role"] == "admin"
    listed = client.get("/admin/accounts", headers=auth(tokens["super_admin"])).json()
    assert email in {a["email"] for a in listed}
    duplicate = client.post("/admin/accounts", json=payload, headers=auth(tokens["super_admin"]))
    assert duplicate.status_code == 409


@pytest.mark.parametrize("payload", [
    {"email": "not-an-email", "password": "password-123", "role": "admin"},
    {"email": "x@test.dev", "password": "short", "role": "admin"},
    {"email": "x@test.dev", "password": "password-123", "role": "root"},
])
def test_create_account_validation_422(client, tokens, payload):
    assert client.post("/admin/accounts", json=payload, headers=auth(tokens["super_admin"])).status_code == 422
