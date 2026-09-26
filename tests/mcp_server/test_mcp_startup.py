"""Startup auth (TODO E.5: credentials exchanged for one scoped session, fail fast) and a stdio
smoke test that launches the real server process against a stub HTTP backend."""
import asyncio
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest

from mcp_server.mcp_server import StartupError, connect_from_env
from tests.mcp_server._support import REPO_ROOT, as_dicts, spec_tools, with_stdio_session

CRED_VARS = ("SILENTSIGNAL_TOKEN", "SILENTSIGNAL_EMAIL", "SILENTSIGNAL_PASSWORD", "USER_BACKEND_URL")
USER = {"id": "u-1", "email": "demo@test.dev", "name": "Demo User"}


@pytest.fixture
def env(monkeypatch):
    for var in CRED_VARS:
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("USER_BACKEND_URL", "http://backend.test")
    return monkeypatch


def connect(handler):
    return asyncio.run(connect_from_env(transport=httpx.MockTransport(handler)))


# ── connect_from_env ───────────────────────────────────────────────────

def test_missing_credentials_fail_fast(env):
    with pytest.raises(StartupError, match="SILENTSIGNAL_TOKEN"):
        asyncio.run(connect_from_env())


def test_email_only_is_not_enough(env):
    env.setenv("SILENTSIGNAL_EMAIL", "demo@test.dev")
    with pytest.raises(StartupError, match="SILENTSIGNAL_PASSWORD"):
        asyncio.run(connect_from_env())


def test_email_password_login_scopes_every_call(env):
    env.setenv("SILENTSIGNAL_EMAIL", "demo@test.dev")
    env.setenv("SILENTSIGNAL_PASSWORD", "pw-123456")
    seen = []

    def handler(request):
        seen.append(request)
        if request.url.path == "/api/auth/login":
            assert json.loads(request.content) == {"email": "demo@test.dev", "password": "pw-123456"}
            return httpx.Response(200, json={"access_token": "tok-login", "token_type": "bearer", "user": USER})
        return httpx.Response(200, json={"protection_active": False})

    async def go():
        backend = await connect_from_env(transport=httpx.MockTransport(handler))
        async with backend:
            await backend.get_current_status()
            return backend.user

    assert asyncio.run(go()) == USER
    assert "authorization" not in seen[0].headers
    assert seen[1].headers["authorization"] == "Bearer tok-login"


def test_token_is_verified_via_me(env):
    env.setenv("SILENTSIGNAL_TOKEN", "tok-given")
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=USER)

    backend = connect(handler)
    asyncio.run(backend.aclose())
    assert backend.user == USER
    assert (seen[0].method, seen[0].url.path) == ("GET", "/api/auth/me")
    assert seen[0].headers["authorization"] == "Bearer tok-given"


def test_rejected_credentials_fail_fast(env):
    env.setenv("SILENTSIGNAL_EMAIL", "demo@test.dev")
    env.setenv("SILENTSIGNAL_PASSWORD", "wrong-password")
    with pytest.raises(StartupError, match="rejected.*Invalid credentials"):
        connect(lambda request: httpx.Response(401, json={"detail": "Invalid credentials"}))


def test_unreachable_backend_fails_fast(env):
    env.setenv("SILENTSIGNAL_TOKEN", "tok")

    def refuse(request):
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(StartupError, match="Could not reach"):
        connect(refuse)


# ── the real process over stdio ────────────────────────────────────────

def _clean_env() -> dict:
    return {k: v for k, v in os.environ.items() if k not in CRED_VARS}


def test_process_without_credentials_exits_with_clear_error():
    proc = subprocess.run(
        [sys.executable, "-m", "mcp_server.mcp_server"], cwd=REPO_ROOT, env=_clean_env(),
        stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60,
    )
    assert proc.returncode == 1
    assert "SILENTSIGNAL_TOKEN" in proc.stderr
    assert proc.stdout == ""  # stdout is the MCP wire — nothing may be printed there


class _StubBackend(BaseHTTPRequestHandler):
    STATUS = {"protection_active": True, "protection_started_at": "2026-09-26T10:00:00+00:00",
              "sensitivity_level": "medium", "pending_alert": None, "active_alert_id": None}

    def _reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        self.server.seen.append(("POST", self.path, self.headers.get("Authorization")))
        if self.path == "/api/auth/login" and body == {"email": USER["email"], "password": "pw-123456"}:
            self._reply(200, {"access_token": "tok-stdio", "token_type": "bearer", "user": USER})
        else:
            self._reply(401, {"detail": "Invalid credentials"})

    def do_GET(self):
        self.server.seen.append(("GET", self.path, self.headers.get("Authorization")))
        if self.path == "/api/status" and self.headers.get("Authorization") == "Bearer tok-stdio":
            self._reply(200, self.STATUS)
        else:
            self._reply(401, {"detail": "Not authenticated"})

    def log_message(self, *args):
        pass


@pytest.fixture
def stub_backend():
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), _StubBackend)
    httpd.seen = []
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield httpd
    httpd.shutdown()
    httpd.server_close()


def test_stdio_smoke_initialize_list_tools_and_call(stub_backend, tmp_path):
    env = {
        "USER_BACKEND_URL": f"http://127.0.0.1:{stub_backend.server_address[1]}",
        "SILENTSIGNAL_EMAIL": USER["email"],
        "SILENTSIGNAL_PASSWORD": "pw-123456",
    }

    async def session_fn(session):
        tools = (await session.list_tools()).tools
        status = await session.call_tool("get_current_status", {})
        return tools, status

    errlog = tmp_path / "server_stderr.log"
    tools, status = asyncio.run(with_stdio_session(env, errlog, session_fn))
    assert as_dicts(tools) == spec_tools(), errlog.read_text()
    assert not status.is_error, status.content[0].text
    assert json.loads(status.content[0].text) == _StubBackend.STATUS
    assert stub_backend.seen == [("POST", "/api/auth/login", None), ("GET", "/api/status", "Bearer tok-stdio")]
