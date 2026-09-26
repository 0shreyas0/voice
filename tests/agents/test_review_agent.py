"""D.6 — Incident Review Agent against the MASTER_PROMPT §5.4 example."""
import json
import re

from agents.review_agent import SYSTEM_PROMPT, build_review_input, review_alert
from tests.agents.fakes import FakeGenAI, MockBackend, bad_key_client, live, text_response

ALERT_ID = "0b6f3c1e-0000-4000-8000-000000000002"
EXAMPLE_OUTPUT = ("At 9:42 PM, elevated vocal stress and 14 seconds of unexpected silence were detected during "
                  "your call. No code word was used. An alert was sent to Priya and cancelled 40 seconds later "
                  "using your cancel word.")

# §5.4 example, as the internal context endpoint would return it (plus fusion-engine extras).
CONTEXT = {
    "alert": {
        "id": ALERT_ID,
        "triggered_at": "2026-09-26T21:42:00+05:30",
        "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": False,
                                 "score": 0.71, "threshold": 0.6, "sensitivity_level": "medium",
                                 "indicators": ["stress", "silence"]},
        "resolution": "cancelled",
        "resolved_at": "2026-09-26T21:42:40+05:30",
        "resolution_method": "cancelword",
        "is_test": False,
        "summary_text": None,
        "dispatches": [{"id": "d-1", "contact_id": "c-1", "contact_name": "Priya", "message_sent": "...",
                        "sent_via": "sms", "sent_at": "2026-09-26T21:42:31+05:30", "used_fallback_template": True,
                        "contact_reply": None, "delivery_status": "sent"}],
    },
    "user": {"id": "u-1", "name": "Asha", "email": "asha@test.dev"},
    "contacts": [],
    "location_link": "location unavailable",
}


def _backend():
    return MockBackend({
        ("GET", f"/api/internal/alerts/{ALERT_ID}/context"): (200, CONTEXT),
        ("PUT", f"/api/internal/alerts/{ALERT_ID}/summary"): lambda b: (200, {"id": ALERT_ID, **b}),
    })


def test_build_review_input_matches_example_shape():
    assert build_review_input(CONTEXT) == {
        "triggered_at": "2026-09-26T21:42:00+05:30",
        "confidence_breakdown": {"stress": 0.82, "breathing": 0.6, "silence_seconds": 14, "codeword_used": False,
                                 "indicators": ["stress", "silence"]},
        "resolution": "cancelled",
        "resolved_at": "2026-09-26T21:42:40+05:30",
        "resolution_method": "cancelword",
        "is_test": False,
        "dispatches": [{"contact_name": "Priya", "sent_at": "2026-09-26T21:42:31+05:30",
                        "delivery_status": "sent", "contact_reply": None}],
    }


def test_review_single_call_and_summary_stored_via_api():
    client = FakeGenAI([text_response(EXAMPLE_OUTPUT)])
    mock = _backend()

    summary = review_alert(ALERT_ID, backend=mock.client(internal_key="k"), client=client)

    assert summary == EXAMPLE_OUTPUT
    assert mock.bodies("PUT", f"/api/internal/alerts/{ALERT_ID}/summary") == [{"summary_text": EXAMPLE_OUTPUT}]
    [req] = client.requests  # exactly one completion, no tools
    assert req["config"].tools is None and req["config"].system_instruction == SYSTEM_PROMPT
    assert json.loads(req["contents"]) == build_review_input(CONTEXT)


def test_test_alert_is_skipped_without_llm_call():
    test_context = {**CONTEXT, "alert": {**CONTEXT["alert"], "is_test": True}}
    mock = MockBackend({("GET", f"/api/internal/alerts/{ALERT_ID}/context"): (200, test_context)})
    client = FakeGenAI()
    assert review_alert(ALERT_ID, backend=mock.client(), client=client) is None
    assert client.requests == []
    assert [c[:2] for c in mock.calls] == [("GET", f"/api/internal/alerts/{ALERT_ID}/context")]  # no summary PUT


def test_llm_failure_returns_none_and_writes_nothing(caplog):
    mock = _backend()  # real genai.Client answering 400 "API key not valid" (no network)
    assert review_alert(ALERT_ID, backend=mock.client(), client=bad_key_client()) is None
    assert "API key not valid" in caplog.text
    assert mock.bodies("PUT", f"/api/internal/alerts/{ALERT_ID}/summary") == []


def test_no_key_returns_none(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("GOOGLE_API_KEY", "")
    assert review_alert(ALERT_ID, backend=_backend().client()) is None


def test_truncated_output_is_not_stored():
    truncated = text_response("At 9:42 PM, elevated", finish_reason="MAX_TOKENS")
    mock = _backend()
    assert review_alert(ALERT_ID, backend=mock.client(), client=FakeGenAI([truncated])) is None
    assert mock.bodies("PUT", f"/api/internal/alerts/{ALERT_ID}/summary") == []


@live
def test_live_example_summary_shape():
    mock = _backend()
    summary = review_alert(ALERT_ID, backend=mock.client())
    sentences = [s for s in re.split(r"(?<=[.!?])\s+", summary.strip()) if s]
    assert 1 <= len(sentences) <= 3, summary
    assert "Priya" in summary
    assert re.search(r"\b(was|were|\w+ed)\b", summary), summary  # past tense
    assert mock.bodies("PUT", f"/api/internal/alerts/{ALERT_ID}/summary") == [{"summary_text": summary}]
