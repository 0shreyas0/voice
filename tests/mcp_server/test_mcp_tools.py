"""Unit tests for the MCP server tool surface (TODO E.1–E.3) against a mocked backend."""
import asyncio
import json
import re

import httpx
import pytest
from mcp import Client

from mcp_server.backend_client import BackendClient
from mcp_server.mcp_server import TEST_ALERT_TEMPLATE, TOOLS, build_server
from tests.mcp_server._support import REPO_ROOT, as_dicts, spec_tools

USER_NAME = "Demo User"
RENDERED_TEST_MESSAGE = TEST_ALERT_TEMPLATE.format(user_name=USER_NAME)


class MockBackend:
    """Records every request; answers from a (method, path) -> (status, json) table."""

    def __init__(self, routes=None):
        self.requests: list[httpx.Request] = []
        self.routes = {
            ("POST", "/api/test-alert"): (201, {"alert_event_id": "a-1", "dispatch_id": "d-1",
                                                "message_sent": RENDERED_TEST_MESSAGE, "delivery_status": "unknown"}),
            **(routes or {}),
        }

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        status, body = self.routes.get((request.method, request.url.path), (200, {"ok": True}))
        return httpx.Response(status, json=body)

    def client(self, token="tok-a") -> BackendClient:
        backend = BackendClient("http://backend.test", token, transport=httpx.MockTransport(self.handler))
        backend.user = {"id": "u-1", "email": "demo@test.dev", "name": USER_NAME}
        return backend


async def _call(backend, name, args=None):
    async with Client(build_server(backend)) as client:
        return await client.call_tool(name, args or {})


def call_tool(backend, name, args=None):
    return asyncio.run(_call(backend, name, args))


def listed_tools() -> list[dict]:
    async def go():
        async with Client(build_server(MockBackend().client())) as client:
            return (await client.list_tools()).tools

    return as_dicts(asyncio.run(go()))


# ── E.1: tool surface matches §6.1 exactly ─────────────────────────────

def test_spec_block_parses_to_nine_tools():
    assert len(spec_tools()) == 9


def test_tool_constant_matches_spec_verbatim():
    assert TOOLS == spec_tools()


def test_listed_tools_match_spec_exactly():
    # names, descriptions and input schemas, in order — no more, no fewer
    assert listed_tools() == spec_tools()


def test_no_real_trigger_dispatch_audio_or_cross_user_tools():
    names = [t["name"] for t in listed_tools()]
    assert len(names) == len(set(names)) == 9
    for name in names:
        if name != "trigger_test_alert":
            assert "trigger" not in name and "dispatch" not in name, name
        assert not any(word in name for word in ("real", "audio", "mic", "stream", "record")), name
    for tool in listed_tools():
        assert "user_id" not in tool["input_schema"].get("properties", {}), tool["name"]


# ── E.2: each tool hits the right endpoint ─────────────────────────────

@pytest.mark.parametrize(
    "tool, args, method, path, params, body",
    [
        ("get_alert_history", {}, "GET", "/api/alerts", {"limit": "10"}, None),
        ("get_alert_history", {"limit": 5, "since": "2026-01-01"}, "GET", "/api/alerts",
         {"limit": "5", "since": "2026-01-01"}, None),
        ("get_current_status", {}, "GET", "/api/status", {}, None),
        ("list_trusted_contacts", {}, "GET", "/api/contacts", {"redact_phone": "true"}, None),
        ("add_trusted_contact", {"name": "Sam", "phone": "+15555550123", "role": "secondary"}, "POST",
         "/api/contacts", {}, {"name": "Sam", "phone": "+15555550123", "role": "secondary"}),
        ("add_trusted_contact", {"name": "Sam", "phone": "+15555550123"}, "POST", "/api/contacts", {},
         {"name": "Sam", "phone": "+15555550123"}),
        ("set_codeword", {"phrase": "purple giraffe"}, "PUT", "/api/config/codeword", {}, {"phrase": "purple giraffe"}),
        ("set_cancelword", {"phrase": "all good here"}, "PUT", "/api/config/cancelword", {}, {"phrase": "all good here"}),
        ("set_sensitivity", {"level": "high"}, "PUT", "/api/config/sensitivity", {}, {"level": "high"}),
        ("trigger_test_alert", {"contact_id": "c-1"}, "POST", "/api/test-alert", {}, {"contact_id": "c-1"}),
        ("explain_last_alert", {}, "GET", "/api/alerts/latest/summary", {}, None),
    ],
)
def test_tool_delegates_to_backend_endpoint(tool, args, method, path, params, body):
    mock = MockBackend()
    result = call_tool(mock.client(token="tok-a"), tool, args)
    assert not result.is_error, result.content[0].text
    assert len(mock.requests) == 1
    req = mock.requests[0]
    assert (req.method, req.url.path) == (method, path)
    assert dict(req.url.params) == params
    assert req.headers["authorization"] == "Bearer tok-a"
    if body is None:
        assert req.content == b""
    else:
        assert json.loads(req.content) == body


def test_tool_result_is_backend_json():
    summary = {"alert_id": "a-9", "triggered_at": "2026-09-01T10:00:00+00:00", "resolution": "confirmed",
               "summary_text": "Code word detected at 10:00; Priya was notified."}
    mock = MockBackend({("GET", "/api/alerts/latest/summary"): (200, summary)})
    result = call_tool(mock.client(), "explain_last_alert")
    assert json.loads(result.content[0].text) == summary


def test_list_trusted_contacts_always_requests_redacted_phones():
    mock = MockBackend()
    call_tool(mock.client(), "list_trusted_contacts", {"redact_phone": False})
    assert mock.requests[0].url.params["redact_phone"] == "true"


def test_undeclared_arguments_are_not_forwarded():
    mock = MockBackend()
    call_tool(mock.client(), "add_trusted_contact",
              {"name": "Sam", "phone": "+15555550123", "user_id": "someone-else", "priority_order": 0})
    assert json.loads(mock.requests[0].content) == {"name": "Sam", "phone": "+15555550123"}


# ── E.3: test alert message is hard-coded, never client-supplied ───────

def test_template_matches_contract():
    contracts = (REPO_ROOT / "CONTRACTS.md").read_text(encoding="utf-8")
    assert TEST_ALERT_TEMPLATE == re.search(r'`TEST_ALERT_TEMPLATE = "(.*)"`', contracts).group(1)


def test_trigger_test_alert_ignores_client_message():
    mock = MockBackend()
    result = call_tool(mock.client(), "trigger_test_alert", {
        "contact_id": "c-1",
        "message": "REAL EMERGENCY - come now",
        "is_test": False,
        "sent_via": "sms",
        "used_fallback_template": False,
    })
    assert not result.is_error, result.content[0].text
    assert len(mock.requests) == 1
    req = mock.requests[0]
    assert (req.method, req.url.path) == ("POST", "/api/test-alert")
    assert json.loads(req.content) == {"contact_id": "c-1"}  # exactly — nothing else forwarded
    assert b"REAL EMERGENCY" not in req.content
    assert json.loads(result.content[0].text)["message_sent"] == RENDERED_TEST_MESSAGE


def test_trigger_test_alert_flags_non_template_backend_message():
    mock = MockBackend({("POST", "/api/test-alert"): (201, {"alert_event_id": "a-1", "dispatch_id": "d-1",
                                                            "message_sent": "HELP ME", "delivery_status": "sent"})})
    result = call_tool(mock.client(), "trigger_test_alert", {"contact_id": "c-1"})
    assert result.is_error
    assert RENDERED_TEST_MESSAGE in result.content[0].text


# ── errors surface as readable tool errors ─────────────────────────────

def test_backend_400_detail_is_returned_as_tool_error():
    reason = "Code word and cancel word sound too similar ('ready' vs 'right')."
    mock = MockBackend({("PUT", "/api/config/codeword"): (400, {"detail": reason})})
    result = call_tool(mock.client(), "set_codeword", {"phrase": "is dinner ready"})
    assert result.is_error
    assert reason in result.content[0].text and "400" in result.content[0].text


def test_backend_422_detail_is_flattened():
    detail = [{"type": "string_pattern_mismatch", "loc": ["body", "phone"], "msg": "String should match pattern"}]
    mock = MockBackend({("POST", "/api/contacts"): (422, {"detail": detail})})
    result = call_tool(mock.client(), "add_trusted_contact", {"name": "Sam", "phone": "abc"})
    assert result.is_error
    assert "phone: String should match pattern" in result.content[0].text


def test_backend_404_on_explain_last_alert():
    mock = MockBackend({("GET", "/api/alerts/latest/summary"): (404, {"detail": "No alerts yet"})})
    result = call_tool(mock.client(), "explain_last_alert")
    assert result.is_error
    assert "No alerts yet" in result.content[0].text


def test_unreachable_backend_is_a_tool_error():
    def refuse(request):
        raise httpx.ConnectError("connection refused", request=request)

    backend = BackendClient("http://backend.test", "tok", transport=httpx.MockTransport(refuse))
    backend.user = {"id": "u-1", "email": "demo@test.dev", "name": USER_NAME}
    result = call_tool(backend, "get_current_status")
    assert result.is_error
    assert "Could not reach" in result.content[0].text


def test_missing_required_argument_sends_nothing():
    mock = MockBackend()
    result = call_tool(mock.client(), "set_sensitivity", {})
    assert result.is_error and "level" in result.content[0].text
    assert mock.requests == []


def test_unknown_tool_is_rejected():
    mock = MockBackend()
    result = call_tool(mock.client(), "trigger_real_alert", {"contact_id": "c-1"})
    assert result.is_error
    assert mock.requests == []


# ── scoping: each server instance only ever uses its own session token ─

def test_two_sessions_use_their_own_tokens():
    mock = MockBackend()
    call_tool(mock.client(token="tok-a"), "get_alert_history")
    call_tool(mock.client(token="tok-b"), "get_alert_history")
    assert [r.headers["authorization"] for r in mock.requests] == ["Bearer tok-a", "Bearer tok-b"]
