"""Incident Review Agent (MASTER_PROMPT §5.4, M14).

One completion call (no tool loop) over structured alert data; the 1–3 sentence summary is
written back through PUT /api/internal/alerts/{id}/summary — never directly to the DB.
Test alerts are not summarized (no Gemini call).

Script:  python -m agents.review_agent <alert_event_id>
"""
import argparse
import json
import logging
from contextlib import nullcontext

import httpx
from google.genai import errors, types

from agents.backend_client import BackendClient
from agents.shared_tool_loop import LLMUnavailable, extract_text, make_client, request_options
from user_backend.config import get_settings

log = logging.getLogger(__name__)

REVIEW_TIMEOUT_SECONDS = 30.0
REVIEW_MAX_TOKENS = 8192  # includes thinking tokens; the summary itself is short
BREAKDOWN_KEYS = ("stress", "breathing", "silence_seconds", "codeword_used", "manual_trigger", "indicators")

SYSTEM_PROMPT = """You write a short, plain-language, factual summary of a resolved SilentSignal
alert event for the user's history page. Input is structured event data
(confidence breakdown, timestamps, which signals fired, resolution type).
Output is 1-3 sentences, past tense, no speculation beyond the given data,
no alarmist language — factual and calm, since the user reading this may
have just been through something frightening."""


def build_review_input(context: dict) -> dict:
    """The structured event data the model sees (§5.4 example shape + who was contacted)."""
    alert = context["alert"]
    breakdown = alert.get("confidence_breakdown") or {}
    return {
        "triggered_at": alert["triggered_at"],
        "confidence_breakdown": {k: breakdown[k] for k in BREAKDOWN_KEYS if k in breakdown},
        "resolution": alert.get("resolution"),
        "resolved_at": alert.get("resolved_at"),
        "resolution_method": alert.get("resolution_method"),
        "is_test": alert.get("is_test", False),
        "dispatches": [
            {"contact_name": d.get("contact_name"), "sent_at": d.get("sent_at"),
             "delivery_status": d.get("delivery_status"), "contact_reply": d.get("contact_reply")}
            for d in alert.get("dispatches", [])
        ],
    }


def review_alert(alert_event_id: str, *, backend: BackendClient | None = None, client=None) -> str | None:
    """Summarize the alert and store the summary. Returns it, or None for a test alert or when the
    LLM is unavailable/failed."""
    with nullcontext(backend) if backend else BackendClient.internal() as backend:
        return _review_alert(alert_event_id, backend, client)


def _review_alert(alert_event_id: str, backend: BackendClient, client) -> str | None:
    context = backend.get_alert_context(alert_event_id)
    if context["alert"].get("is_test"):
        log.info("alert %s: test alert; not summarized", alert_event_id)
        return None
    review_input = build_review_input(context)
    try:
        # Keep a reference: an unreferenced genai.Client is garbage-collected mid-call and closes its HTTP client.
        client = client or make_client()
        response = client.models.generate_content(
            model=get_settings().gemini_model,
            contents=json.dumps(review_input, indent=2, default=str),
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_PROMPT,
                automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                max_output_tokens=REVIEW_MAX_TOKENS,
                http_options=request_options(REVIEW_TIMEOUT_SECONDS, max_retries=2),
            ),
        )
    except (LLMUnavailable, errors.APIError, httpx.HTTPError) as exc:
        log.warning("alert %s: review LLM unavailable: %s", alert_event_id, exc)
        return None
    summary = extract_text(response)
    finish_reason = response.candidates[0].finish_reason if response.candidates else None
    if finish_reason != types.FinishReason.STOP or not summary:
        log.warning("alert %s: review produced no usable summary (finish_reason=%s)", alert_event_id, finish_reason)
        return None
    backend.set_summary(alert_event_id, summary)
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Summarize one alert with the Incident Review Agent.")
    parser.add_argument("alert_event_id")
    parser.add_argument("--backend-url", default=None)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    with BackendClient.internal(args.backend_url) as backend:
        summary = review_alert(args.alert_event_id, backend=backend)
    print(summary if summary is not None else "(no summary: LLM unavailable)")


if __name__ == "__main__":
    main()
