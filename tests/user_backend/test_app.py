"""App wiring: CORS from settings."""
from user_backend.config import get_settings


def test_cors_preflight_allows_configured_origin(client):
    origin = get_settings().cors_origins[0]
    r = client.options("/api/auth/login", headers={"Origin": origin, "Access-Control-Request-Method": "POST"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == origin


def test_cors_rejects_unknown_origin(client):
    r = client.options(
        "/api/auth/login",
        headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in r.headers
