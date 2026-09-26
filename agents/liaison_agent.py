"""Contact Liaison Agent (MASTER_PROMPT §5.3, M13) — fallback first, LLM second.

run_liaison(alert_event_id):
  1. Fetch the alert context over the internal API.
  2. For every contact not yet dispatched, the render_fallback() message is computed and held
     BEFORE any LLM call (R3).
  3. Unless the circuit breaker is open (or no key is configured), make ONE Gemini call in a
     worker thread under a hard LLM_DEADLINE_SECONDS deadline, forcing send_sms function calls.
     Each call is a draft, checked by a field-presence validator; nothing is sent back to the model.
  4. Every remaining contact is dispatched via POST /api/alerts/{id}/dispatch with its valid LLM
     draft (used_fallback_template=false) or its held fallback (true).

The LLM's only tool is send_sms, whose calls are just drafts; nothing it does can change alert
status (R1/R4). LLM problems never raise; only an
unreachable backend does.

Script:  python -m agents.liaison_agent <alert_event_id>
"""
import argparse
import json
import logging
import threading
import time
from contextlib import nullcontext
from datetime import datetime

from google.genai import types

from agents.backend_client import BackendClient, BackendError
from agents.shared_tool_loop import LLMUnavailable, function_tools, make_client, request_options
from user_backend.config import get_settings
from user_backend.services.sms_dispatch import render_fallback

log = logging.getLogger(__name__)

LLM_DEADLINE_SECONDS = 3.0       # hard deadline for the whole LLM attempt (§5.3)
LLM_MAX_TOKENS = 2048
BREAKER_THRESHOLD = 3            # consecutive LLM failures before skipping the LLM (§8)
BREAKER_COOLDOWN_SECONDS = 60.0
MAX_SMS_CHARS = 1600             # Twilio's message body limit

SYSTEM_PROMPT = """You are triggered only after the deterministic fusion engine has confirmed a
real distress event and the cancel window has expired. Your job is to compose
the outbound message to each trusted contact, tailored by their role:
- primary contacts: full detail (location link, timestamp, brief description
  of what was detected, optionally an audio snippet reference)
- secondary/workplace contacts: shorter, more discreet wording, no audio
  reference, still includes location and timestamp

Hard requirements for every message, regardless of tailoring:
- Must always include: user's name, timestamp, and a location link.
- Must never omit these even if asked to shorten the message further.
- Do not speculate beyond what the confidence_breakdown data actually shows."""

TOOLS = [
    {
        "name": "send_sms",
        "description": "Send the composed alert message to a contact via SMS.",
        "input_schema": {
            "type": "object",
            "properties": {
                "contact_id": {"type": "string"},
                "message": {"type": "string"},
            },
            "required": ["contact_id", "message"],
        },
    },
]


class CircuitBreaker:
    """After `threshold` consecutive failures, allow() is False for `cooldown` seconds.
    The failure count only resets on success, so one more failure after the cooldown re-opens it."""

    def __init__(self, threshold: int = BREAKER_THRESHOLD, cooldown: float = BREAKER_COOLDOWN_SECONDS):
        self.threshold = threshold
        self.cooldown = cooldown
        self._lock = threading.Lock()
        self.reset()

    def reset(self) -> None:
        self.failures = 0
        self.open_until = 0.0

    def allow(self) -> bool:
        with self._lock:
            return time.monotonic() >= self.open_until

    def record(self, success: bool) -> None:
        with self._lock:
            if success:
                self.failures = 0
                return
            self.failures += 1
            if self.failures >= self.threshold:
                self.open_until = time.monotonic() + self.cooldown


breaker = CircuitBreaker()  # in-process state, shared by every run_liaison call


def format_timestamp(value) -> str:
    """ISO 8601 -> the same display format render_fallback uses for datetimes."""
    try:
        return datetime.fromisoformat(value).strftime("%Y-%m-%d %H:%M:%S %Z").rstrip()
    except (TypeError, ValueError):
        return str(value)


def validate_message(message: str, *, user_name: str, timestamp: str, location_link: str) -> list[str]:
    """Field-presence validator: returns the problems found (empty list = valid)."""
    text = message.lower()
    problems = [f"missing {label} {value!r}" for label, value in
                (("user's name", user_name), ("timestamp", timestamp), ("location link", location_link))
                if value.lower() not in text]
    if len(message) > MAX_SMS_CHARS:
        problems.append(f"longer than {MAX_SMS_CHARS} characters")
    return problems


class _Run:
    """State of one run_liaison call, shared by the main thread and the LLM worker thread.
    `lock` + `closed` guarantee a late LLM response is ignored, and dispatch_remaining()
    sends exactly one message per contact."""

    def __init__(self, backend: BackendClient, alert_id: str, contacts: list[dict], fallback: str,
                 required: dict):
        self.backend = backend
        self.alert_id = alert_id
        self.contacts = contacts            # priority order, none dispatched yet
        self.fallback = fallback            # held non-LLM message (same for every contact)
        self.required = required            # user_name / timestamp / location_link
        self.drafts: dict[str, str] = {}    # contact_id -> validated LLM message
        self.results: list[dict] = []
        self.lock = threading.Lock()
        self.closed = False
        self.llm_done = threading.Event()

    def all_drafted(self) -> bool:
        return all(c["id"] in self.drafts for c in self.contacts)

    # ── drafts (LLM worker thread) ────────────────────────────────────
    def accept_drafts(self, calls) -> None:
        """Keep each valid send_sms call as its contact's draft (a later valid one replaces it)."""
        with self.lock:
            if self.closed:
                log.warning("alert %s: LLM response arrived after the deadline; ignored", self.alert_id)
                return
            for call in calls:
                args = dict(call.args or {})
                contact = next((c for c in self.contacts if c["id"] == args.get("contact_id")), None)
                message = args.get("message")
                if call.name != "send_sms" or contact is None or not isinstance(message, str):
                    log.info("alert %s: draft rejected: unknown contact or malformed call", self.alert_id)
                    continue
                problems = validate_message(message, **self.required)
                if problems:
                    log.info("alert %s: draft for %s rejected: %s", self.alert_id, contact["id"], "; ".join(problems))
                    continue
                self.drafts[contact["id"]] = message

    # ── dispatch (main thread, after the LLM window) ──────────────────
    def _send(self, contact: dict) -> dict:
        """Dispatch one contact: its valid LLM draft, else the held fallback. Caller holds `lock`.
        A network error propagates (backend unreachable)."""
        draft = self.drafts.get(contact["id"])
        message, used_fallback = (draft, False) if draft else (self.fallback, True)
        entry = {"contact_id": contact["id"], "contact_name": contact["name"], "role": contact.get("role"),
                 "message": message, "used_fallback_template": used_fallback}
        try:
            entry.update(self.backend.dispatch(self.alert_id, contact["id"], message, "sms", used_fallback))
        except BackendError as exc:
            entry.update(error=str(exc), status_code=exc.status_code)
        self.results.append(entry)
        log.info("alert %s: dispatch to contact %s (fallback=%s): %s", self.alert_id, contact["id"],
                 used_fallback, entry.get("error") or entry.get("delivery_status"))
        return entry

    def dispatch_remaining(self) -> list[dict]:
        with self.lock:
            self.closed = True
            for contact in self.contacts:
                if self._send(contact).get("status_code") == 409:
                    break  # alert was cancelled: stop sending
        return self.results


def _llm_input(alert: dict, required: dict, contacts: list[dict]) -> str:
    event = {
        **required,
        "confidence_breakdown": alert.get("confidence_breakdown"),
        "contacts": [{"contact_id": c["id"], "name": c["name"], "role": c.get("role")} for c in contacts],
    }
    return (
        "The cancel window has expired. Compose one message per contact below, tailored to their role. "
        f"In this single response, call send_sms exactly once for each of the {len(contacts)} contacts; "
        "there is no follow-up turn. Keep each message SMS-length.\n"
        f"Every message must contain these exact strings: \"{required['user_name']}\", "
        f"\"{required['timestamp']}\" and \"{required['location_link']}\".\n"
        "No audio snippet is available; do not reference one.\n\n"
        f"Event data:\n{json.dumps(event, indent=2, default=str)}"
    )


def _llm_config() -> types.GenerateContentConfig:
    return types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        tools=function_tools(TOOLS),
        tool_config=types.ToolConfig(function_calling_config=types.FunctionCallingConfig(
            mode="ANY", allowed_function_names=["send_sms"])),  # the reply must be send_sms calls
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
        thinking_config=types.ThinkingConfig(thinking_level="low"),
        max_output_tokens=LLM_MAX_TOKENS,
        http_options=request_options(LLM_DEADLINE_SECONDS, max_retries=0),
    )


def _llm_worker(run: _Run, client, prompt: str) -> None:
    """The one Gemini call for this alert. Its send_sms calls become drafts; no reply is sent back."""
    try:
        response = client.models.generate_content(model=get_settings().gemini_liaison_model, contents=prompt,
                                                  config=_llm_config())
        run.accept_drafts(response.function_calls or [])
    except Exception as exc:  # any LLM failure just means the held fallback is used
        log.warning("alert %s: liaison LLM failed: %s: %s", run.alert_id, type(exc).__name__, exc)
    finally:
        run.llm_done.set()


def _attempt_llm(run: _Run, alert: dict, client) -> None:
    """Try to get a valid LLM draft for every contact within the hard deadline. Never raises."""
    if not breaker.allow():
        log.warning("alert %s: LLM circuit open; using fallback template", run.alert_id)
        return
    if client is None:
        try:
            client = make_client()
        except LLMUnavailable:
            log.info("alert %s: no Gemini key; using fallback template", run.alert_id)
            return
    prompt = _llm_input(alert, run.required, run.contacts)
    threading.Thread(target=_llm_worker, args=(run, client, prompt), daemon=True).start()
    run.llm_done.wait(LLM_DEADLINE_SECONDS)
    with run.lock:
        run.closed = True  # a late response can no longer add drafts
        success = run.all_drafted()
    breaker.record(success)
    if not success:
        log.warning("alert %s: LLM did not produce valid messages for every contact in time", run.alert_id)


def run_liaison(alert_event_id: str, *, backend: BackendClient | None = None, llm_client=None) -> list[dict]:
    """Dispatch the alert to every not-yet-notified contact. Returns one entry per dispatch."""
    with nullcontext(backend) if backend else BackendClient.internal() as backend:
        return _run_liaison(alert_event_id, backend, llm_client)


def _run_liaison(alert_event_id: str, backend: BackendClient, llm_client) -> list[dict]:
    context = backend.get_alert_context(alert_event_id)
    alert = context["alert"]
    already = {d["contact_id"] for d in alert["dispatches"]}
    contacts = [c for c in context["contacts"] if c["id"] not in already]
    if not contacts:
        return []

    required = {"user_name": context["user"]["name"],
                "timestamp": format_timestamp(alert["triggered_at"]),
                "location_link": context["location_link"]}
    # Fallback first (R3): held in hand before the LLM is ever called.
    fallback = render_fallback(required["user_name"], required["timestamp"], required["location_link"])
    run = _Run(backend, str(alert["id"]), contacts, fallback, required)
    _attempt_llm(run, alert, llm_client)
    return run.dispatch_remaining()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Contact Liaison Agent for one alert.")
    parser.add_argument("alert_event_id")
    parser.add_argument("--backend-url", default=None)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    with BackendClient.internal(args.backend_url) as backend:
        print(json.dumps(run_liaison(args.alert_event_id, backend=backend), indent=2, default=str))


if __name__ == "__main__":
    main()
