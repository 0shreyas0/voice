"""Onboarding Agent (MASTER_PROMPT §5.1, M12).

Configures code word, cancel word, contacts and sensitivity through conversation. Every tool
call is a user-authenticated backend REST call, so the backend's validation (including the real
collision_check service) is the authority; its 4xx `detail` goes back to the model as an
{"error": ...} function response for the model to explain.

When every save in a tool round succeeds, the reply is a deterministic confirmation (one sentence
per save + what is still to set up) instead of a second Gemini call.

Interactive:  python -m agents.onboarding_agent --email demo@silentsignal.dev --password demo-password-123
"""
import argparse
import logging
import sys

import httpx

from agents.backend_client import BackendClient, BackendError
from agents.shared_tool_loop import LLMUnavailable, make_client, run_agent

log = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are the setup assistant for SilentSignal, a personal safety app. Your only
job is to help the user configure: a code word, a cancel word, trusted contacts,
and a sensitivity level, through natural conversation.

Rules:
- You may only change configuration by calling the provided tools. Never claim
  something is saved unless the tool call succeeded.
- When the user proposes a code word or cancel word, check it against the
  collision rules before calling set_codeword/set_cancelword:
  1. Reject overly generic words likely to occur in normal conversation
     (e.g. "help", "stop", "wait") — warn the user and ask for an alternative.
  2. Reject a code word and cancel word that are phonetically or textually
     similar enough to be confused under stress or poor audio
     (e.g. "leaving now" vs "leaving soon").
  3. If a collision or genericity issue is found, explain it plainly and
     suggest 2-3 alternatives, then wait for the user's choice — do not
     silently pick one for them.
- Confirm each save back to the user in one short sentence.
- You have no ability to trigger, cancel, or test alerts. Do not imply you do."""

TOOLS = [
    {
        "name": "add_contact",
        "description": "Add a trusted contact to the user's account.",
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string"},
                "phone": {"type": "string"},
                "role": {"type": "string", "enum": ["primary", "secondary", "workplace", "other"]},
            },
            "required": ["name", "phone"],
        },
    },
    {
        "name": "set_codeword",
        "description": "Set the user's distress code word after collision checks have passed.",
        "input_schema": {
            "type": "object",
            "properties": {"phrase": {"type": "string"}},
            "required": ["phrase"],
        },
    },
    {
        "name": "set_cancelword",
        "description": "Set the user's cancel word after collision checks have passed.",
        "input_schema": {
            "type": "object",
            "properties": {"phrase": {"type": "string"}},
            "required": ["phrase"],
        },
    },
    {
        "name": "set_sensitivity",
        "description": "Set detection sensitivity level.",
        "input_schema": {
            "type": "object",
            "properties": {"level": {"type": "string", "enum": ["low", "medium", "high"]}},
            "required": ["level"],
        },
    },
]


def make_tool_dispatch(backend: BackendClient):
    """Map each §5.1 tool to its backend endpoint. BackendError propagates -> {"error": ...} function response."""
    def dispatch(name: str, args: dict):
        if name == "add_contact":
            return backend.add_contact(args["name"], args["phone"], args.get("role"))
        if name == "set_codeword":
            return backend.set_codeword(args["phrase"])
        if name == "set_cancelword":
            return backend.set_cancelword(args["phrase"])
        if name == "set_sensitivity":
            return backend.set_sensitivity(args["level"])
        raise ValueError(f"unknown tool: {name}")
    return dispatch


ROLE_PHRASES = {"primary": "a primary", "secondary": "a secondary", "workplace": "a workplace"}


def _saved_sentence(outcome: dict) -> str:
    name, output = outcome["name"], outcome["output"]
    if name == "add_contact":
        return f"Added {output['name']} as {ROLE_PHRASES.get(output.get('role'), 'a trusted')} contact."
    if name == "set_codeword":
        return "Your code word is saved."
    if name == "set_cancelword":
        return "Your cancel word is saved."
    return f"Sensitivity set to {output['sensitivity_level']}."


def _still_to_set_up(backend: BackendClient) -> list[str]:
    config = backend.get_config()
    missing = [label for label, done in (("a code word", config["codeword_set"]),
                                         ("a cancel word", config["cancelword_set"])) if not done]
    if not backend.list_contacts():
        missing.append("a trusted contact")
    return missing


def make_confirmation(backend: BackendClient):
    """final_reply_fn for run_agent: confirm a fully successful tool round without another Gemini
    call. Any failed call -> None, so the model sees the error and explains it (§5.1)."""
    def confirm(outcomes: list[dict]) -> str | None:
        if any("error" in o for o in outcomes):
            return None
        lines = [_saved_sentence(o) for o in outcomes]
        try:
            missing = _still_to_set_up(backend)
        except (BackendError, httpx.HTTPError) as exc:  # the saves stand; just skip the checklist
            log.info("could not compute remaining setup: %s", exc)
            missing = []
        if missing:
            lines.append("Still to set up: " + ", ".join(missing) + ".")
        return "\n".join(lines)
    return confirm


def chat(backend: BackendClient, messages: list[dict], *, client=None) -> str:
    """One assistant reply for a conversation of plain {role, content} messages."""
    return run_agent(SYSTEM_PROMPT, TOOLS, make_tool_dispatch(backend), messages, client=client,
                     final_reply_fn=make_confirmation(backend))


def main() -> None:
    parser = argparse.ArgumentParser(description="Chat with the SilentSignal Onboarding Agent.")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    parser.add_argument("--backend-url", default=None)
    args = parser.parse_args()
    try:
        client = make_client()
    except LLMUnavailable as exc:
        sys.exit(str(exc))

    with BackendClient(args.backend_url) as backend:
        backend.login(args.email, args.password)
        messages: list[dict] = []
        print("SilentSignal setup assistant. Empty line or Ctrl+C to quit.")
        while True:
            try:
                text = input("you> ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if not text:
                break
            messages.append({"role": "user", "content": text})
            reply = chat(backend, messages, client=client)
            messages.append({"role": "assistant", "content": reply})
            print(f"assistant> {reply}")


if __name__ == "__main__":
    main()
