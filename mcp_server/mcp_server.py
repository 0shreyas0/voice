"""SilentSignal MCP server (MASTER_PROMPT.md §6) over stdio.

Run from the repo root:  .venv/Scripts/python -m mcp_server.mcp_server

Auth (§6.3 / TODO E.5): at startup the server exchanges credentials for ONE scoped backend
session — `SILENTSIGNAL_TOKEN`, or `SILENTSIGNAL_EMAIL` + `SILENTSIGNAL_PASSWORD` — against
`USER_BACKEND_URL`. Every tool call then runs with that user's bearer token, so the backend's
ownership checks confine all data to that one user. Missing/invalid credentials fail fast.

Every tool delegates to an existing user-backend REST endpoint; there is no business logic
here and no tool can trigger a real (non-test) alert or touch audio.
"""
import asyncio
import json
import logging
import os
import sys

import httpx
from mcp import types
from mcp.server import Server
from mcp.server.stdio import stdio_server

from mcp_server.backend_client import BackendClient, BackendError

logger = logging.getLogger("silentsignal.mcp")

DEFAULT_BACKEND_URL = "http://127.0.0.1:8000"

# Hard-coded here intentionally — cannot be overridden by any MCP client input.
TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."

# MASTER_PROMPT.md §6.1, verbatim: exactly these nine tools — no more, no fewer.
TOOLS = [
    {
        "name": "get_alert_history",
        "description": "Fetch the user's past distress alerts (read-only).",
        "input_schema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "default": 10},
                "since": {"type": "string", "description": "ISO 8601 date, optional"},
            },
        },
    },
    {
        "name": "get_current_status",
        "description": "Whether protection is currently active and the current sensitivity level.",
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "list_trusted_contacts",
        "description": "List trusted contacts by name and role. Phone numbers omitted unless caller is authenticated as account owner.",
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "add_trusted_contact",
        "description": "Add a trusted contact. Client should confirm with the user before calling.",
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string"},
                "phone": {"type": "string"},
                "role": {"type": "string"},
            },
            "required": ["name", "phone"],
        },
    },
    {
        "name": "set_codeword",
        "description": "Set the distress code word. Server re-runs collision checks against the existing cancel word.",
        "input_schema": {
            "type": "object",
            "properties": {"phrase": {"type": "string"}},
            "required": ["phrase"],
        },
    },
    {
        "name": "set_cancelword",
        "description": "Set the cancel word. Server re-runs collision checks against the existing code word.",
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
    {
        "name": "trigger_test_alert",
        "description": "Send a clearly-labeled TEST message to a contact. Never sends a real unlabeled emergency alert — hard-coded server-side.",
        "input_schema": {
            "type": "object",
            "properties": {"contact_id": {"type": "string"}},
            "required": ["contact_id"],
        },
    },
    {
        "name": "explain_last_alert",
        "description": "Return the Incident Review Agent's plain-language summary for the most recent alert event.",
        "input_schema": {"type": "object", "properties": {}},
    },
]
_TOOLS_BY_NAME = {t["name"]: t for t in TOOLS}


class StartupError(Exception):
    """Missing or rejected credentials / unreachable backend at startup."""


async def _dispatch(backend: BackendClient, name: str, args: dict):
    # Each branch forwards only the arguments its §6.1 schema declares; anything else is dropped.
    if name == "get_alert_history":
        return await backend.get_alert_history(limit=args.get("limit", 10), since=args.get("since"))
    if name == "get_current_status":
        return await backend.get_current_status()
    if name == "list_trusted_contacts":
        return await backend.list_contacts(redact_phone=True)
    if name == "add_trusted_contact":
        return await backend.add_contact(args["name"], args["phone"], args.get("role"))
    if name == "set_codeword":
        return await backend.set_codeword(args["phrase"])
    if name == "set_cancelword":
        return await backend.set_cancelword(args["phrase"])
    if name == "set_sensitivity":
        return await backend.set_sensitivity(args["level"])
    if name == "trigger_test_alert":
        # Only contact_id reaches the backend; a client-supplied "message" (or anything else) never does.
        return await backend.send_test_alert(args["contact_id"])
    if name == "explain_last_alert":
        return await backend.get_last_alert_summary()
    raise ValueError(f"Unknown tool: {name}")


def _result(payload, is_error: bool = False) -> types.CallToolResult:
    text = payload if isinstance(payload, str) else json.dumps(payload, indent=2, default=str)
    return types.CallToolResult(content=[types.TextContent(text=text)], is_error=is_error)


def build_server(backend: BackendClient) -> Server:
    """MCP server bound to one authenticated backend session."""

    async def list_tools(ctx, params) -> types.ListToolsResult:
        return types.ListToolsResult(
            tools=[
                types.Tool(name=t["name"], description=t["description"], input_schema=t["input_schema"])
                for t in TOOLS
            ]
        )

    async def call_tool(ctx, params: types.CallToolRequestParams) -> types.CallToolResult:
        tool = _TOOLS_BY_NAME.get(params.name)
        if tool is None:
            return _result(f"Unknown tool: {params.name}", is_error=True)
        args = params.arguments or {}
        missing = [k for k in tool["input_schema"].get("required", []) if k not in args]
        if missing:
            return _result(f"Missing required argument(s): {', '.join(missing)}", is_error=True)

        try:
            result = await _dispatch(backend, params.name, args)
        except BackendError as e:
            msg = f"SilentSignal backend rejected the request ({e})"
            if e.status_code == 401:
                msg += ". The MCP session is no longer valid; restart the server with fresh credentials."
            return _result(msg, is_error=True)
        except httpx.HTTPError as e:
            return _result(f"Could not reach the SilentSignal backend: {type(e).__name__}: {e}", is_error=True)

        if params.name == "trigger_test_alert":
            # Defense in depth: the backend must have sent exactly the hard-coded TEST template.
            expected = TEST_ALERT_TEMPLATE.format(user_name=backend.user["name"])
            if result.get("message_sent") != expected:
                return _result(
                    {"error": "Backend reported a message that is not the hard-coded TEST template.",
                     "expected_message": expected, "backend_response": result},
                    is_error=True,
                )
        return _result(result)

    return Server("silentsignal", on_list_tools=list_tools, on_call_tool=call_tool)


async def connect_from_env(transport=None) -> BackendClient:
    """Exchange env credentials for a scoped backend session (fails fast)."""
    base_url = os.environ.get("USER_BACKEND_URL") or DEFAULT_BACKEND_URL
    token = os.environ.get("SILENTSIGNAL_TOKEN")
    email = os.environ.get("SILENTSIGNAL_EMAIL")
    password = os.environ.get("SILENTSIGNAL_PASSWORD")
    if not token and not (email and password):
        raise StartupError(
            "No credentials: set SILENTSIGNAL_TOKEN, or SILENTSIGNAL_EMAIL and SILENTSIGNAL_PASSWORD "
            "(and USER_BACKEND_URL if the backend is not at http://127.0.0.1:8000)."
        )

    backend = BackendClient(base_url, token, transport=transport)
    try:
        if token:
            await backend.fetch_me()
        else:
            await backend.login(email, password)
    except BackendError as e:
        await backend.aclose()
        how = "SILENTSIGNAL_TOKEN" if token else "SILENTSIGNAL_EMAIL/SILENTSIGNAL_PASSWORD"
        raise StartupError(f"Backend at {base_url} rejected {how} ({e})") from None
    except httpx.HTTPError as e:
        await backend.aclose()
        raise StartupError(f"Could not reach the SilentSignal backend at {base_url}: {type(e).__name__}: {e}") from None
    return backend


async def _serve() -> None:
    backend = await connect_from_env()
    async with backend:
        logger.info("Scoped MCP session for %s", backend.user.get("email"))
        server = build_server(backend)
        async with stdio_server() as (read_stream, write_stream):
            await server.run(read_stream, write_stream, server.create_initialization_options())


def main() -> None:
    # stdout is the MCP wire — all logging goes to stderr.
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    try:
        asyncio.run(_serve())
    except StartupError as e:
        print(f"silentsignal-mcp: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
