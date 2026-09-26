"""Plain Gemini function-calling loop shared by all agents (MASTER_PROMPT §5 — no frameworks).

run_agent() sends the conversation, executes every function call through `tool_dispatch_fn`,
returns all results in one user turn, and repeats until the model answers without calling tools
(or an optional `final_reply_fn` supplies the reply itself, saving a Gemini call).
A tool that raises is reported back to the model as {"error": ...}, never raised.
Tools are given in the §5 shape ({name, description, input_schema}) and converted here.
"""
import logging

import httpx
from google import genai
from google.genai import types

from user_backend.config import get_settings

log = logging.getLogger(__name__)

DEFAULT_MAX_TURNS = 8
DEFAULT_TIMEOUT = 30.0  # seconds per Gemini request
DEFAULT_MAX_TOKENS = 4096
# The Gemini API rejects request deadlines under 10s (400 INVALID_ARGUMENT). Shorter limits,
# like the Liaison's 3s, are enforced by the caller's own deadline, not the HTTP timeout.
MIN_REQUEST_TIMEOUT = 10.0


class LLMUnavailable(RuntimeError):
    """No Gemini API key configured."""


class AgentError(RuntimeError):
    """The LLM request failed at the transport level, or the loop ended without a final answer."""


def make_client() -> genai.Client:
    key = get_settings().gemini_api_key
    if not key:
        raise LLMUnavailable("GEMINI_API_KEY is not configured")
    return genai.Client(api_key=key)


def request_options(timeout: float, max_retries: int) -> types.HttpOptions:
    """Per-request HTTP options. google-genai takes the timeout in milliseconds."""
    return types.HttpOptions(timeout=int(max(timeout, MIN_REQUEST_TIMEOUT) * 1000),
                             retry_options=types.HttpRetryOptions(attempts=max_retries + 1))


def extract_text(response) -> str:
    return (response.text or "").strip()


def _to_content(message: dict) -> types.Content:
    """{role: "user"|"assistant", content: str} -> Gemini Content (roles "user" / "model")."""
    role = "model" if message["role"] == "assistant" else "user"
    return types.Content(role=role, parts=[types.Part(text=message["content"])])


def function_tools(tools: list[dict]) -> list[types.Tool]:
    """§5-shape tool dicts -> Gemini function declarations (input_schema passed through verbatim)."""
    return [types.Tool(function_declarations=[
        types.FunctionDeclaration(name=t["name"], description=t["description"],
                                  parameters_json_schema=t["input_schema"])
        for t in tools])]


def _run_tool(tool_dispatch_fn, call) -> tuple[types.Part, dict]:
    """Run one call. Returns the function-response part for the model and an outcome
    {"name", "args", "output"} or {"name", "args", "error"} for final_reply_fn."""
    args = dict(call.args or {})
    try:
        response = {"output": tool_dispatch_fn(call.name, args)}
    except Exception as exc:  # every tool failure goes back to the model, not up the stack
        log.info("tool %s failed: %s", call.name, exc)
        response = {"error": str(exc)}
    part = types.Part.from_function_response(name=call.name, response=response)
    part.function_response.id = call.id  # pair the result with its call
    return part, {"name": call.name, "args": args, **response}


def run_agent(system_prompt: str, tools: list[dict], tool_dispatch_fn, messages: list[dict], *,
              client=None, model: str | None = None, max_turns: int = DEFAULT_MAX_TURNS,
              timeout: float = DEFAULT_TIMEOUT, max_retries: int = 2,
              max_tokens: int = DEFAULT_MAX_TOKENS, request_extras: dict | None = None,
              final_reply_fn=None) -> str:
    """Run the tool loop and return the final reply. `messages` is not mutated.

    `timeout` (seconds) / `max_retries` apply to each Gemini request. `request_extras` is merged
    into the GenerateContentConfig (e.g. {"thinking_config": types.ThinkingConfig(thinking_level="low")}).
    `final_reply_fn(outcomes) -> str | None` is called after each tool round with that round's
    outcomes (see _run_tool); a string ends the loop as the reply without another Gemini call.
    """
    client = client or make_client()
    model = model or get_settings().gemini_model
    config = types.GenerateContentConfig(
        system_instruction=system_prompt,
        tools=function_tools(tools) if tools else None,
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),  # we run the loop
        max_output_tokens=max_tokens,
        http_options=request_options(timeout, max_retries),
        **(request_extras or {}),
    )
    contents = [_to_content(m) for m in messages]
    for _ in range(max_turns):
        try:
            response = client.models.generate_content(model=model, contents=contents, config=config)
        except httpx.HTTPError as exc:  # keep LLM transport failures distinct from backend ones
            raise AgentError(f"LLM request failed: {type(exc).__name__}: {exc}") from exc
        calls = response.function_calls
        if not calls:
            return extract_text(response)
        # Append the model turn unchanged: Gemini 3 thought signatures must be sent back as received.
        contents.append(response.candidates[0].content)
        parts, outcomes = zip(*(_run_tool(tool_dispatch_fn, c) for c in calls))
        contents.append(types.Content(role="user", parts=list(parts)))
        if final_reply_fn is not None:
            reply = final_reply_fn(list(outcomes))
            if reply is not None:
                return reply
    raise AgentError(f"agent did not finish within {max_turns} turns")
