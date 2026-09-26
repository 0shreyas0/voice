"""Live integration (TODO E.5 + E.CHECKPOINT) against a real user backend on port 8040.

Starts `uvicorn user_backend.main:app --port 8040` for this module and kills it afterwards.
Skipped while user_backend/main.py does not exist; the test-alert test also needs routes/dispatch.py.
SMS/push are forced to dry-run and the LLM agents are disabled for the backend process.
"""
import asyncio
import json
import os
import socket
import subprocess
import sys
import time
from uuid import uuid4

import httpx
import pytest
from mcp import Client

from mcp_server.mcp_server import TEST_ALERT_TEMPLATE, StartupError, build_server, connect_from_env
from tests.mcp_server._support import REPO_ROOT, with_stdio_session

PORT = 8040
URL = f"http://127.0.0.1:{PORT}"
PASSWORD = "mcp-live-password-123"


@pytest.fixture(scope="module")
def live_backend(tmp_path_factory):
    if not (REPO_ROOT / "user_backend/main.py").exists():
        pytest.skip("user backend not built yet (missing user_backend/main.py)")
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", PORT)) == 0:
            pytest.fail(f"port {PORT} is already in use; stop the stale server first")

    log_path = tmp_path_factory.mktemp("live") / "uvicorn.log"
    env = {**os.environ, "SMS_DRY_RUN": "true",
           "LIAISON_ENABLED": "false", "REVIEW_ENABLED": "false"}
    with open(log_path, "w") as log:
        proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "user_backend.main:app", "--port", str(PORT)],
            cwd=REPO_ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
        )
    try:
        deadline = time.monotonic() + 30
        while True:
            if proc.poll() is not None:
                pytest.fail(f"backend exited early:\n{log_path.read_text()}")
            try:
                httpx.get(f"{URL}/api/auth/me", timeout=1)  # any response (401) means it's up
                break
            except httpx.HTTPError:
                if time.monotonic() > deadline:
                    pytest.fail(f"backend did not start within 30s:\n{log_path.read_text()}")
                time.sleep(0.3)
        yield URL
    finally:
        proc.terminate()
        proc.wait(timeout=10)


# ── test setup helpers (direct REST, not via MCP) ──────────────────────

def signup(name: str) -> dict:
    email = f"{uuid4()}@test.dev"
    r = httpx.post(f"{URL}/api/auth/signup", json={"email": email, "password": PASSWORD, "name": name})
    assert r.status_code == 201, r.text
    body = r.json()
    return {"email": email, "password": PASSWORD, "token": body["access_token"], "user": body["user"]}


def create_alert(user: dict) -> dict:
    r = httpx.post(f"{URL}/api/alerts", headers={"Authorization": f"Bearer {user['token']}"},
                   json={"confidence_breakdown": {"codeword_used": True, "score": 1.0}})
    assert r.status_code == 201, r.text
    return r.json()


def set_summary(alert_id: str, text: str) -> None:
    from user_backend.config import get_settings

    r = httpx.put(f"{URL}/api/internal/alerts/{alert_id}/summary",
                  headers={"X-Internal-Key": get_settings().internal_api_key}, json={"summary_text": text})
    assert r.status_code == 200, r.text


async def open_session(monkeypatch, user: dict):
    """Production startup path: env credentials -> connect_from_env (one scoped session)."""
    monkeypatch.setenv("USER_BACKEND_URL", URL)
    monkeypatch.delenv("SILENTSIGNAL_TOKEN", raising=False)
    monkeypatch.setenv("SILENTSIGNAL_EMAIL", user["email"])
    monkeypatch.setenv("SILENTSIGNAL_PASSWORD", user["password"])
    return await connect_from_env()


async def call(backend, name: str, args: dict | None = None):
    async with Client(build_server(backend)) as client:
        return await client.call_tool(name, args or {})


def payload(result):
    assert not result.is_error, result.content[0].text
    return json.loads(result.content[0].text)


# ── E.5: two sessions never see each other's data ──────────────────────

def test_two_sessions_only_see_their_own_alert_history(live_backend, monkeypatch):
    alice, bob = signup("Alice"), signup("Bob")
    alice_ids = {create_alert(alice)["id"], create_alert(alice)["id"]}
    bob_ids = {create_alert(bob)["id"]}

    async def go():
        seen = {}
        for label, user in (("alice", alice), ("bob", bob)):
            async with await open_session(monkeypatch, user) as backend:
                seen[label] = {a["id"] for a in payload(await call(backend, "get_alert_history", {"limit": 100}))["items"]}
        return seen

    seen = asyncio.run(go())
    assert seen["alice"] == alice_ids
    assert seen["bob"] == bob_ids


def test_alert_history_accepts_iso_date_since(live_backend, monkeypatch):
    user = signup("Ivy")
    alert_id = create_alert(user)["id"]

    async def go():
        async with await open_session(monkeypatch, user) as backend:
            past = payload(await call(backend, "get_alert_history", {"since": "2020-01-01"}))
            future = payload(await call(backend, "get_alert_history", {"since": "2099-01-01"}))
            return past, future

    past, future = asyncio.run(go())
    assert [a["id"] for a in past["items"]] == [alert_id]
    assert future["items"] == []


def test_token_credential_path(live_backend, monkeypatch):
    user = signup("Tara")
    monkeypatch.setenv("USER_BACKEND_URL", URL)
    monkeypatch.setenv("SILENTSIGNAL_TOKEN", user["token"])

    async def go():
        async with await connect_from_env() as backend:
            return backend.user, payload(await call(backend, "get_current_status"))

    me, status = asyncio.run(go())
    assert me["id"] == user["user"]["id"]
    assert "protection_active" in status


def test_bad_password_fails_fast(live_backend, monkeypatch):
    user = signup("Wes")
    monkeypatch.setenv("USER_BACKEND_URL", URL)
    monkeypatch.delenv("SILENTSIGNAL_TOKEN", raising=False)
    monkeypatch.setenv("SILENTSIGNAL_EMAIL", user["email"])
    monkeypatch.setenv("SILENTSIGNAL_PASSWORD", "not-the-password")
    with pytest.raises(StartupError, match="rejected"):
        asyncio.run(connect_from_env())


# ── E.CHECKPOINT phrases, end-to-end through the real stdio process ────

def test_checkpoint_last_alert_and_add_roommate_over_stdio(live_backend, tmp_path):
    user = signup("Maya")
    alert = create_alert(user)
    summary = "Maya's code word was detected at 10:02 PM; Priya was notified and the alert was confirmed."
    set_summary(alert["id"], summary)
    phone = "+1555" + str(uuid4().int)[:7]

    async def session_fn(session):
        # "what was my last alert about?"
        last = await session.call_tool("explain_last_alert", {})
        # "add my roommate as a backup contact" — Claude may first try role "backup"; the backend's
        # readable 422 tells it the valid roles, and it retries with "secondary".
        wrong_role = await session.call_tool("add_trusted_contact",
                                             {"name": "Roommate Sam", "phone": phone, "role": "backup"})
        added = await session.call_tool("add_trusted_contact",
                                        {"name": "Roommate Sam", "phone": phone, "role": "secondary"})
        listed = await session.call_tool("list_trusted_contacts", {})
        return last, wrong_role, added, listed

    env = {"USER_BACKEND_URL": URL, "SILENTSIGNAL_EMAIL": user["email"], "SILENTSIGNAL_PASSWORD": PASSWORD}
    errlog = tmp_path / "server_stderr.log"
    last, wrong_role, added, listed = asyncio.run(with_stdio_session(env, errlog, session_fn))

    last = payload(last)
    assert last["alert_id"] == alert["id"]
    assert last["summary_text"] == summary

    assert wrong_role.is_error
    assert "secondary" in wrong_role.content[0].text

    contact = payload(added)
    assert (contact["name"], contact["role"]) == ("Roommate Sam", "secondary")

    assert phone not in listed.content[0].text  # phones redacted
    sam = [c for c in payload(listed) if c["id"] == contact["id"]]
    assert sam and sam[0]["phone"] == "***" + phone[-4:]


def test_explain_last_alert_without_alerts_is_readable_error(live_backend, monkeypatch):
    user = signup("Nora")

    async def go():
        async with await open_session(monkeypatch, user) as backend:
            return await call(backend, "explain_last_alert")

    result = asyncio.run(go())
    assert result.is_error
    assert "404" in result.content[0].text


# ── E.3 live: the backend rejects extra fields (422), so success proves nothing extra was sent ──

def test_trigger_test_alert_live_ignores_client_message(live_backend, monkeypatch):
    if not (REPO_ROOT / "user_backend/routes/dispatch.py").exists():
        pytest.skip("POST /api/test-alert not built yet (missing user_backend/routes/dispatch.py)")
    user = signup("Leo")

    async def go():
        async with await open_session(monkeypatch, user) as backend:
            contact = payload(await call(backend, "add_trusted_contact",
                                         {"name": "Priya", "phone": "+15555550100", "role": "primary"}))
            sent = await call(backend, "trigger_test_alert",
                              {"contact_id": contact["id"], "message": "REAL EMERGENCY - come now"})
            history = payload(await call(backend, "get_alert_history"))
            return sent, history

    sent, history = asyncio.run(go())
    body = payload(sent)
    assert body["message_sent"] == TEST_ALERT_TEMPLATE.format(user_name="Leo")
    test_alert = [a for a in history["items"] if a["id"] == body["alert_event_id"]]
    assert test_alert and test_alert[0]["is_test"] is True
