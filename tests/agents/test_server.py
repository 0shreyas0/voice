"""Agents service (CONTRACTS §7) with a fake LLM and a mocked user backend."""
import pytest
from fastapi.testclient import TestClient

from agents import server
from tests.agents.fakes import FakeGenAI, MockBackend, client_error, tool_response

AUTH = {"Authorization": "Bearer user-token"}
CHAT = "/agents/onboarding/chat"
HI = {"messages": [{"role": "user", "content": "hi"}]}


def _backend(me_status=200, sensitivity_status=200):
    config = {"codeword_set": False, "cancelword_set": False, "codeword_masked": None,
              "cancelword_masked": None, "sensitivity_level": "high"}
    return MockBackend({
        ("GET", "/api/auth/me"): (me_status, {"id": "u-1", "email": "a@test.dev", "name": "Asha"}
                                  if me_status == 200 else {"detail": "invalid token"}),
        ("PUT", "/api/config/sensitivity"): (sensitivity_status, config if sensitivity_status == 200
                                             else {"detail": "level must be low, medium or high"}),
        ("GET", "/api/config"): (200, config),
        ("GET", "/api/contacts"): (200, []),
    })


@pytest.fixture
def wire():
    """wire(llm_client, mock_backend) -> TestClient with both injected."""
    def _wire(llm, mock):
        server.app.dependency_overrides[server.llm_client] = lambda: llm
        server.app.dependency_overrides[server.backend_options] = lambda: {"base_url": mock.url, "transport": mock.transport}
        return TestClient(server.app)
    yield _wire
    server.app.dependency_overrides.clear()


def test_missing_bearer_is_401():
    assert TestClient(server.app).post(CHAT, json=HI).status_code == 401


def test_no_gemini_key_is_503(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_API_KEY", "")
    resp = TestClient(server.app).post(CHAT, json=HI, headers=AUTH)
    assert resp.status_code == 503 and "GEMINI_API_KEY" in resp.json()["detail"]


def test_onboarding_chat_acts_as_user(wire):
    mock = _backend()
    llm = FakeGenAI([tool_response(("set_sensitivity", {"level": "high"}))])
    history = [{"role": "user", "content": "hi"}, {"role": "assistant", "content": "Hello!"},
               {"role": "user", "content": "make it high sensitivity"}]

    resp = wire(llm, mock).post(CHAT, json={"messages": history}, headers=AUTH)

    reply = "Sensitivity set to high.\nStill to set up: a code word, a cancel word, a trusted contact."
    assert resp.status_code == 200 and len(llm.requests) == 1
    assert resp.json() == {"reply": reply, "messages": history + [{"role": "assistant", "content": reply}]}
    assert mock.bodies("PUT", "/api/config/sensitivity") == [{"level": "high"}]
    assert all(c[3]["authorization"] == "Bearer user-token" for c in mock.calls)


def test_onboarding_rejected_token_is_401_without_llm_call(wire):
    llm = FakeGenAI()
    resp = wire(llm, _backend(me_status=401)).post(CHAT, json=HI, headers=AUTH)
    assert resp.status_code == 401 and llm.requests == []


def test_llm_error_is_502(wire):
    resp = wire(FakeGenAI([client_error()]), _backend()).post(CHAT, json=HI, headers=AUTH)
    assert resp.status_code == 502


def test_agent_that_never_finishes_is_502(wire):
    llm = FakeGenAI(handler=lambda req: tool_response(("set_sensitivity", {"level": "extreme"})))
    resp = wire(llm, _backend(sensitivity_status=422)).post(CHAT, json=HI, headers=AUTH)  # every save fails
    assert resp.status_code == 502


def test_cors_allows_configured_origin():
    resp = TestClient(server.app).options(CHAT, headers={
        "Origin": "http://localhost:8081", "Access-Control-Request-Method": "POST"})
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:8081"
