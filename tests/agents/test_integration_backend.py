"""Agents against a real user backend over HTTP (no mocks on the backend side).

Start one first:  .venv/Scripts/python -m uvicorn user_backend.main:app --port 8030  (tests default to http://127.0.0.1:8030)
URL override:     AGENTS_IT_BACKEND_URL. The whole module skips if the backend is unreachable;
cases needing a not-yet-registered route skip individually. The LLM is a fake unless @live.
"""
import json
import os
import re
from uuid import uuid4

import httpx
import pytest
from google.genai import errors

from agents import liaison_agent, onboarding_agent
from agents.backend_client import BackendClient, BackendError
from agents.liaison_agent import format_timestamp, run_liaison
from agents.review_agent import review_alert
from tests.agents.fakes import FakeGenAI, live, prompt_text, text_response, tool_response, tool_results
from user_backend.services.sms_dispatch import render_fallback

BASE_URL = os.environ.get("AGENTS_IT_BACKEND_URL", "http://127.0.0.1:8030")


@pytest.fixture(scope="module")
def paths() -> set[str]:
    try:
        spec = httpx.get(f"{BASE_URL}/openapi.json", timeout=3).json()
    except httpx.HTTPError:
        pytest.skip(f"user backend not reachable at {BASE_URL}")
    return set(spec["paths"])


def need(paths: set[str], pattern: str) -> None:
    if not any(re.fullmatch(pattern, p) for p in paths):
        pytest.skip(f"backend route {pattern} not registered yet")


@pytest.fixture(autouse=True)
def fresh_breaker():
    liaison_agent.breaker.reset()


@pytest.fixture
def user(paths):
    """A fresh signed-up user: (BackendClient as that user, name)."""
    name = f"IT {uuid4().hex[:6]}"
    resp = httpx.post(f"{BASE_URL}/api/auth/signup", timeout=10,
                      json={"email": f"{uuid4()}@test.dev", "password": "agents-it-password", "name": name})
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    with BackendClient(BASE_URL, token=token) as backend:
        yield backend, name


def _alert_with_contacts(backend: BackendClient) -> str:
    backend.add_contact("Priya", f"+1555{uuid4().int % 10**7:07d}", "primary")
    backend.add_contact("Sam", f"+1555{uuid4().int % 10**7:07d}", "secondary")
    alert = backend._request("POST", "/api/alerts", json={
        "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": False},
        "location_lat": 12.97, "location_lng": 77.59})
    return alert["id"]


def _raising_llm():
    def fail(req):
        raise errors.ServerError(503, {"error": {"code": 503, "message": "The model is overloaded.", "status": "UNAVAILABLE"}})
    return FakeGenAI(handler=fail)


def _tailoring_llm():
    """Fake LLM that composes role-tailored messages from the real event data it is given."""
    def compose(req):
        event = json.loads(prompt_text(req).split("Event data:\n", 1)[1])
        calls = []
        for c in event["contacts"]:
            base = f"{event['user_name']} ({event['timestamp']}) location: {event['location_link']}"
            detail = " Elevated vocal stress and 14s of silence were detected. Please call now." if c["role"] == "primary" else ""
            calls.append(("send_sms", {"contact_id": c["contact_id"], "message": f"SilentSignal: {base}.{detail}"}))
        return tool_response(*calls)
    return FakeGenAI(handler=compose)


# ── D.2 Onboarding: tool dispatch through the real collision_check ────


def test_onboarding_valid_pair_saves(user):
    backend, _ = user
    dispatch = onboarding_agent.make_tool_dispatch(backend)
    dispatch("set_codeword", {"phrase": "purple giraffe"})
    config = dispatch("set_cancelword", {"phrase": "pineapple sunrise"})
    assert config["codeword_set"] and config["cancelword_set"]


def test_onboarding_colliding_pair_surfaces_backend_400(user):
    backend, _ = user
    llm = FakeGenAI([tool_response(("set_codeword", {"phrase": "is dinner ready"}),
                                   ("set_cancelword", {"phrase": "not right now"})),
                     text_response("Those two sound too similar; try 'all clear' or 'green light'.")])
    onboarding_agent.chat(backend, [{"role": "user", "content": "code: is dinner ready, cancel: not right now"}], client=llm)
    assert len(llm.requests) == 2  # the failed save goes back to the model to explain
    _, rejected = tool_results(llm.requests[1])
    assert rejected["response"]["error"].startswith("400: ")  # the real collision_check reason
    assert backend.get_config()["cancelword_set"] is False


def test_onboarding_confirmation_uses_real_config_and_contacts(user):
    backend, _ = user
    first = FakeGenAI([tool_response(("set_codeword", {"phrase": "purple giraffe"}))])
    reply = onboarding_agent.chat(backend, [{"role": "user", "content": "code word purple giraffe"}], client=first)
    assert reply == "Your code word is saved.\nStill to set up: a cancel word, a trusted contact."

    second = FakeGenAI([tool_response(("set_cancelword", {"phrase": "pineapple sunrise"}),
                                      ("add_contact", {"name": "Priya", "phone": f"+1555{uuid4().int % 10**7:07d}",
                                                       "role": "primary"}))])
    reply = onboarding_agent.chat(backend, [{"role": "user", "content": "cancel word + Priya"}], client=second)
    assert reply == "Your cancel word is saved.\nAdded Priya as a primary contact."  # nothing left to set up
    assert len(first.requests) == len(second.requests) == 1


def test_onboarding_duplicate_contact_409_surfaced(user):
    backend, _ = user
    dispatch = onboarding_agent.make_tool_dispatch(backend)
    dispatch("add_contact", {"name": "Priya", "phone": "+15555550100", "role": "primary"})
    with pytest.raises(BackendError) as exc:
        dispatch("add_contact", {"name": "Priya again", "phone": "+15555550100"})
    assert exc.value.status_code == 409


# ── D.4 / D.5 Liaison (needs AGENT-DETECTION's dispatch route) ────────


def test_liaison_broken_llm_sends_fallback_recorded_in_db(user, paths):
    need(paths, r"/api/alerts/\{[^}]+\}/dispatch")
    backend, name = user
    alert_id = _alert_with_contacts(backend)

    results = run_liaison(alert_id, backend=BackendClient.internal(BASE_URL), llm_client=_raising_llm())

    detail = backend._request("GET", f"/api/alerts/{alert_id}")
    expected = render_fallback(name, format_timestamp(detail["triggered_at"]), "https://maps.google.com/?q=12.97,77.59")
    assert len(results) == 2 and len(detail["dispatches"]) == 2
    for d in detail["dispatches"]:
        assert d["used_fallback_template"] is True and d["message_sent"] == expected and d["sent_via"] == "sms"
    # idempotent: a second run finds every contact already dispatched
    assert run_liaison(alert_id, backend=BackendClient.internal(BASE_URL), llm_client=_raising_llm()) == []


def test_liaison_happy_path_role_tailored_recorded_in_db(user, paths):
    need(paths, r"/api/alerts/\{[^}]+\}/dispatch")
    backend, _ = user
    alert_id = _alert_with_contacts(backend)

    llm = _tailoring_llm()
    run_liaison(alert_id, backend=BackendClient.internal(BASE_URL), llm_client=llm)

    assert len(llm.requests) == 1
    by_name = {d["contact_name"]: d for d in backend._request("GET", f"/api/alerts/{alert_id}")["dispatches"]}
    assert by_name["Priya"]["used_fallback_template"] is False and by_name["Sam"]["used_fallback_template"] is False
    assert "vocal stress" in by_name["Priya"]["message_sent"] and "vocal stress" not in by_name["Sam"]["message_sent"]


# ── D.6 Review ─────────────────────────────────────────────────────────


def test_review_summary_written_via_internal_api(user, paths):
    backend, _ = user
    alert_id = _alert_with_contacts(backend)
    summary = "Elevated vocal stress and 14 seconds of silence were detected during your call."
    llm = FakeGenAI([text_response(summary)])

    assert review_alert(alert_id, backend=BackendClient.internal(BASE_URL), client=llm) == summary

    assert backend._request("GET", f"/api/alerts/{alert_id}")["summary_text"] == summary
    sent = json.loads(llm.requests[0]["contents"])
    assert sent["confidence_breakdown"]["silence_seconds"] == 14


def test_review_skips_test_alerts(user):
    backend, _ = user
    alert = backend._request("POST", "/api/alerts", json={"is_test": True})
    llm = FakeGenAI()
    assert review_alert(alert["id"], backend=BackendClient.internal(BASE_URL), client=llm) is None
    assert llm.requests == [] and backend._request("GET", f"/api/alerts/{alert['id']}")["summary_text"] is None


def test_internal_endpoints_reject_missing_key(paths):
    with BackendClient(BASE_URL) as anonymous:
        with pytest.raises(BackendError) as exc:
            anonymous.get_alert_context(str(uuid4()))
    assert exc.value.status_code == 401


# ── live: real Gemini API + real backend ──────────────────────────────


@live
def test_live_liaison_real_llm(user, paths):
    need(paths, r"/api/alerts/\{[^}]+\}/dispatch")
    backend, _ = user
    alert_id = _alert_with_contacts(backend)
    run_liaison(alert_id, backend=BackendClient.internal(BASE_URL))
    dispatches = backend._request("GET", f"/api/alerts/{alert_id}")["dispatches"]
    assert len(dispatches) == 2 and all(d["used_fallback_template"] is False for d in dispatches), dispatches


@live
def test_live_review_real_llm(user):
    backend, _ = user
    alert_id = _alert_with_contacts(backend)
    summary = review_alert(alert_id, backend=BackendClient.internal(BASE_URL))
    assert summary and backend._request("GET", f"/api/alerts/{alert_id}")["summary_text"] == summary


@live
def test_live_onboarding_collision_real_backend(user):
    backend, _ = user
    reply = onboarding_agent.chat(backend, [{"role": "user", "content":
        "My code word is 'is dinner ready' and my cancel word is 'not right now'."}])
    config = backend._request("GET", "/api/config")
    assert not (config["codeword_set"] and config["cancelword_set"]), reply

