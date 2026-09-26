"""Shared helpers for the MCP server tests."""
import json
import sys
from pathlib import Path

import anyio
from mcp import ClientSession, StdioServerParameters, stdio_client

REPO_ROOT = Path(__file__).resolve().parents[2]


def spec_tools() -> list[dict]:
    """The JSON block under '### 6.1' in MASTER_PROMPT.md — the source of truth for the tool list."""
    text = (REPO_ROOT / "MASTER_PROMPT.md").read_text(encoding="utf-8")
    block = text.split("### 6.1", 1)[1].split("```json", 1)[1].split("```", 1)[0]
    return json.loads(block)


def as_dicts(tools) -> list[dict]:
    return [{"name": t.name, "description": t.description, "input_schema": t.input_schema} for t in tools]


async def with_stdio_session(env: dict, errlog_path: Path, fn, timeout: float = 60):
    """Launch `python -m mcp_server.mcp_server` as a subprocess (exactly as Claude Desktop does),
    run the initialize handshake, then `await fn(session)` and return its result."""
    params = StdioServerParameters(
        command=sys.executable, args=["-m", "mcp_server.mcp_server"], env=env, cwd=str(REPO_ROOT)
    )
    with open(errlog_path, "w", encoding="utf-8") as errlog, anyio.fail_after(timeout):
        async with stdio_client(params, errlog=errlog) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()
                return await fn(session)
