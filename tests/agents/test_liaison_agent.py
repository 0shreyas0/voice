"""D.3–D.5 — Contact Liaison Agent: fallback first, LLM second (3s deadline, validator, circuit breaker)."""
import itertools
import threading
import time

import pytest
from google import genai
from google.genai import errors

from agents import liaison_agent, shared_tool_loop
from agents.liaison_agent import SYSTEM_PROMPT, TOOLS, run_liaison
from agents.shared_tool_loop import MIN_REQUEST_TIMEOUT
from tests.agents.fakes import (FakeGenAI, MockBackend, bad_key_client, client_error, live, prompt_text,
                                text_response, tool_response)
from user_backend.services.sms_dispatch import render_fallback

ALERT_ID = "0b6f3c1e-0000-4000-8000-000000000001"
LINK = "https://maps.google.com/?q=12.97,77.59"
STAMP = "2026-09-26 16:12:00 UTC"
PRIMARY, WORK = "c-primary", "c-work"
FALLBACK = render_fallback("Asha", STAMP, LINK)

PRIMARY_MSG = (f"Asha may need help. SilentSignal detected elevated vocal stress and 14s of silence during a call "
               f"at {STAMP}. Location: {LINK}. Please call or check on her now.")
WORK_MSG = f"Please check on Asha when you can ({STAMP}). Location: {LINK}"


def _context(dispatches=()):
    return {
        "alert": {"id": ALERT_ID, "triggered_at": "2026-09-26T16:12:00+00:00", "resolved_at": None,
                  "resolution": None, "is_test": False, "location_lat": 12.97, "location_lng": 77.59,
                  "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14,
                                           "codeword_used": False, "indicators": ["stress", "silence"]},
                  "dispatches": list(dispatches)},
        "user": {"id": "u-1", "name": "Asha", "email": "asha@test.dev"},
        "contacts": [
            {"id": PRIMARY, "name": "Priya", "phone": "+15555550100", "role": "primary", "priority_order": 0},
            {"id": WORK, "name": "Sam", "phone": "+15555550101", "role": "workplace", "priority_order": 1},
        ],
        "location_link": LINK,
    }


def _backend(context=None, dispatch_status=201):
    ids = itertools.count(1)

    def dispatch(body):
        if dispatch_status != 201:
            return dispatch_status, {"detail": "alert cancelled"}
        return 201, {"dispatch_id": f"d-{next(ids)}", "delivery_status": "unknown", "provider_id": None, "error": None}

    return MockBackend({
        ("GET", f"/api/internal/alerts/{ALERT_ID}/context"): (200, context or _context()),
        ("POST", f"/api/alerts/{ALERT_ID}/dispatch"): dispatch,
    })


def _dispatched(mock):
    return {b["contact_id"]: b for b in mock.bodies("POST", f"/api/alerts/{ALERT_ID}/dispatch")}


@pytest.fixture(autouse=True)
def fresh_breaker():
    liaison_agent.breaker.reset()
    yield
    liaison_agent.breaker.reset()


def _raising_client():
    def fail(req):
        raise errors.ServerError(503, {"error": {"code": 503, "message": "The model is overloaded.", "status": "UNAVAILABLE"}})
    return FakeGenAI(handler=fail)


def _no_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_API_KEY", "")


# ── fallback path (built and tested first) ────────────────────────────


def test_no_key_sends_fallback_to_every_contact(monkeypatch):
    _no_key(monkeypatch)
    mock = _backend()

    results = run_liaison(ALERT_ID, backend=mock.client(internal_key="k"))

    sent = _dispatched(mock)
    assert set(sent) == {PRIMARY, WORK}
    for body in sent.values():
        assert body == {"contact_id": body["contact_id"], "message": FALLBACK, "sent_via": "sms",
                        "used_fallback_template": True}
    assert all(c[3]["x-internal-key"] == "k" for c in mock.calls)
    assert [r["contact_id"] for r in results] == [PRIMARY, WORK]  # priority order
    assert all(r["used_fallback_template"] and r["dispatch_id"] for r in results)


def test_fallback_contains_name_timestamp_and_link():
    assert "Asha" in FALLBACK and STAMP in FALLBACK and LINK in FALLBACK
    assert liaison_agent.format_timestamp("2026-09-26T16:12:00+00:00") == STAMP


def test_fallback_is_rendered_before_the_llm_is_called(monkeypatch):
    order = []
    real_render = liaison_agent.render_fallback
    monkeypatch.setattr(liaison_agent, "render_fallback", lambda *a: order.append("fallback") or real_render(*a))
    client = FakeGenAI(handler=lambda req: order.append("llm") or text_response("no tools"))

    run_liaison(ALERT_ID, backend=_backend().client(), llm_client=client)

    assert order[:2] == ["fallback", "llm"]


def test_already_dispatched_contacts_are_skipped():
    existing = {"id": "d-old", "contact_id": PRIMARY, "contact_name": "Priya"}
    mock = _backend(_context([existing]))
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=_raising_client())
    assert set(_dispatched(mock)) == {WORK}


def test_all_contacts_already_dispatched_makes_no_llm_call():
    existing = [{"id": "d1", "contact_id": PRIMARY}, {"id": "d2", "contact_id": WORK}]
    client = FakeGenAI()
    mock = _backend(_context(existing))
    assert run_liaison(ALERT_ID, backend=mock.client(), llm_client=client) == []
    assert client.requests == [] and _dispatched(mock) == {}


def test_zero_contacts_makes_no_llm_call():
    context = {**_context(), "contacts": []}
    client = FakeGenAI()
    assert run_liaison(ALERT_ID, backend=_backend(context).client(), llm_client=client) == []
    assert client.requests == []


def test_no_key_makes_no_llm_call(monkeypatch):
    _no_key(monkeypatch)
    def no_client(**kwargs):
        raise AssertionError("a Gemini client was created without a key")
    monkeypatch.setattr(shared_tool_loop.genai, "Client", no_client)
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client())
    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())


def test_cancelled_alert_409_stops_dispatching(monkeypatch):
    _no_key(monkeypatch)
    mock = _backend(dispatch_status=409)
    results = run_liaison(ALERT_ID, backend=mock.client())
    assert len(results) == 1 and results[0]["status_code"] == 409


# ── D.4: forcibly broken LLM -> fallback, used_fallback_template=true ──


def test_raising_llm_client_falls_back():
    mock = _backend()
    results = run_liaison(ALERT_ID, backend=mock.client(), llm_client=_raising_client())
    assert all(b["used_fallback_template"] and b["message"] == FALLBACK for b in _dispatched(mock).values())
    assert len(results) == 2


def test_bad_api_key_real_sdk_falls_back(caplog):
    mock = _backend()  # real genai.Client; its HTTP layer answers 400 "API key not valid" (no network)
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=bad_key_client())
    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())
    assert "ClientError: 400 INVALID_ARGUMENT" in caplog.text  # the SDK's own error, not a test artefact


def test_permission_denied_client_error_falls_back():
    mock = _backend()
    llm = FakeGenAI([client_error(403, "Permission denied on resource.", "PERMISSION_DENIED")])
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=llm)
    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())


def test_llm_timeout_hits_hard_deadline_then_falls_back():
    release = threading.Event()
    client = FakeGenAI(handler=lambda req: release.wait(10) or text_response("too late"))
    mock = _backend()

    start = time.monotonic()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
    elapsed = time.monotonic() - start
    release.set()

    assert 2.9 <= elapsed < 4.0  # the real 3s deadline, not the hung call
    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())


def test_late_llm_output_after_deadline_is_ignored(monkeypatch, caplog):
    monkeypatch.setattr(liaison_agent, "LLM_DEADLINE_SECONDS", 0.2)
    release, processed = threading.Event(), threading.Event()
    real_accept = liaison_agent._Run.accept_drafts
    monkeypatch.setattr(liaison_agent._Run, "accept_drafts",
                        lambda self, calls: (real_accept(self, calls), processed.set()))

    def slow(req):
        release.wait(5)
        return tool_response(("send_sms", {"contact_id": PRIMARY, "message": PRIMARY_MSG}))

    client = FakeGenAI(handler=slow)
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
    release.set()
    assert processed.wait(2)  # the worker handled its late response

    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())
    assert len(mock.bodies("POST", f"/api/alerts/{ALERT_ID}/dispatch")) == 2
    assert len(client.requests) == 1
    assert "after the deadline; ignored" in caplog.text


# ── D.5: happy path + validator ───────────────────────────────────────


def test_happy_path_role_tailored_llm_messages():
    client = FakeGenAI([tool_response(("send_sms", {"contact_id": PRIMARY, "message": PRIMARY_MSG}),
                                          ("send_sms", {"contact_id": WORK, "message": WORK_MSG}))])
    mock = _backend()

    start = time.monotonic()
    results = run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
    assert time.monotonic() - start < 1.0  # returns as soon as the one response is processed
    assert len(client.requests) == 1  # exactly one Gemini call per alert; nothing is sent back

    sent = _dispatched(mock)
    assert sent[PRIMARY]["message"] == PRIMARY_MSG and sent[PRIMARY]["used_fallback_template"] is False
    assert sent[WORK]["message"] == WORK_MSG and sent[WORK]["used_fallback_template"] is False
    assert [r["role"] for r in results] == ["primary", "workplace"]

    config = client.requests[0]["config"]
    declarations = config.tools[0].function_declarations
    assert config.system_instruction == SYSTEM_PROMPT
    assert [(d.name, d.description, d.parameters_json_schema) for d in declarations] == [
        (t["name"], t["description"], t["input_schema"]) for t in TOOLS]
    assert config.thinking_config.thinking_level.value.lower() == "low"
    calling = config.tool_config.function_calling_config
    assert calling.mode.value == "ANY" and calling.allowed_function_names == ["send_sms"]
    # The HTTP timeout is floored at the API's 10s minimum; the 3s deadline is enforced by run_liaison.
    assert config.http_options.timeout == int(max(liaison_agent.LLM_DEADLINE_SECONDS, MIN_REQUEST_TIMEOUT) * 1000)
    assert config.http_options.retry_options.attempts == 1
    prompt = prompt_text(client.requests[0])
    assert all(s in prompt for s in ("Asha", STAMP, LINK, PRIMARY, WORK, "primary", "workplace"))
    assert "call send_sms exactly once for each of the 2 contacts" in prompt
    assert "+1555" not in prompt  # phone numbers are not sent to the LLM


def test_message_missing_location_link_uses_fallback_for_that_contact():
    no_link = f"Please check on Asha ({STAMP})."
    client = FakeGenAI([
        tool_response(("send_sms", {"contact_id": PRIMARY, "message": PRIMARY_MSG}),
                      ("send_sms", {"contact_id": WORK, "message": no_link})),
    ])
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)

    sent = _dispatched(mock)
    assert sent[PRIMARY]["used_fallback_template"] is False
    assert sent[WORK] == {"contact_id": WORK, "message": FALLBACK, "sent_via": "sms", "used_fallback_template": True}
    assert len(client.requests) == 1  # the rejected draft is not retried


def test_validator_rules():
    ok = dict(user_name="Asha", timestamp=STAMP, location_link=LINK)
    assert liaison_agent.validate_message(PRIMARY_MSG, **ok) == []
    assert liaison_agent.validate_message(PRIMARY_MSG.replace("Asha", "She"), **ok) == ["missing user's name 'Asha'"]
    assert liaison_agent.validate_message(PRIMARY_MSG.replace(STAMP, "just now"), **ok)[0].startswith("missing timestamp")
    assert liaison_agent.validate_message(PRIMARY_MSG + "x" * 1600, **ok) == ["longer than 1600 characters"]


# ── scope / one dispatch per contact ──────────────────────────────────


def test_send_sms_to_unknown_contact_is_ignored():
    client = FakeGenAI([tool_response(("send_sms", {"contact_id": "c-stranger", "message": PRIMARY_MSG}))])
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
    sent = _dispatched(mock)
    assert set(sent) == {PRIMARY, WORK}  # only the alert's own contacts, via fallback
    assert all(b["used_fallback_template"] for b in sent.values())


def test_repeated_drafts_still_mean_one_dispatch_per_contact():
    revised = PRIMARY_MSG.replace("Please call", "Call")
    client = FakeGenAI([tool_response(("send_sms", {"contact_id": PRIMARY, "message": PRIMARY_MSG}),
                                      ("send_sms", {"contact_id": PRIMARY, "message": revised}),
                                      ("send_sms", {"contact_id": WORK, "message": WORK_MSG}))])
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
    bodies = mock.bodies("POST", f"/api/alerts/{ALERT_ID}/dispatch")
    assert [b["contact_id"] for b in bodies] == [PRIMARY, WORK]  # priority order, once each
    assert bodies[0]["message"] == revised  # the latest valid draft wins
    assert len(client.requests) == 1


def test_only_tool_is_send_sms_and_alert_status_is_never_touched():
    assert [t["name"] for t in TOOLS] == ["send_sms"]
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=_raising_client())
    assert not any("resolve" in c[1] for c in mock.calls)


# ── circuit breaker ───────────────────────────────────────────────────


def test_circuit_breaker_skips_llm_after_three_failures_until_cooldown():
    client = _raising_client()
    for _ in range(4):
        mock = _backend()
        run_liaison(ALERT_ID, backend=mock.client(), llm_client=client)
        assert all(b["used_fallback_template"] for b in _dispatched(mock).values())
    assert len(client.requests) == 3  # 4th run skipped the LLM entirely

    liaison_agent.breaker.open_until = 0.0  # cooldown elapsed -> half-open: one trial call
    run_liaison(ALERT_ID, backend=_backend().client(), llm_client=client)
    assert len(client.requests) == 4
    assert not liaison_agent.breaker.allow()  # trial failed -> open again


def test_success_resets_breaker():
    liaison_agent.breaker.failures = 2
    client = FakeGenAI([tool_response(("send_sms", {"contact_id": PRIMARY, "message": PRIMARY_MSG}),
                                          ("send_sms", {"contact_id": WORK, "message": WORK_MSG}))])
    run_liaison(ALERT_ID, backend=_backend().client(), llm_client=client)
    assert liaison_agent.breaker.failures == 0


# ── live (real Gemini API) ───────────────────────────────────────────


@live
def test_live_happy_path_role_tailored():
    mock = _backend()
    results = run_liaison(ALERT_ID, backend=mock.client())
    sent = _dispatched(mock)
    assert set(sent) == {PRIMARY, WORK}
    assert all(b["used_fallback_template"] is False for b in sent.values()), results
    assert sent[PRIMARY]["message"] != sent[WORK]["message"]
    for body in sent.values():
        assert liaison_agent.validate_message(body["message"], user_name="Asha", timestamp=STAMP, location_link=LINK) == []


@live
def test_live_bad_key_falls_back():
    mock = _backend()
    run_liaison(ALERT_ID, backend=mock.client(), llm_client=genai.Client(api_key="invalid-key"))
    assert all(b["used_fallback_template"] for b in _dispatched(mock).values())
