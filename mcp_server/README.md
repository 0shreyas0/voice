# SilentSignal MCP server

A stdio MCP server that exposes exactly the nine tools in `MASTER_PROMPT.md` §6.1. Each tool
calls the user backend REST API (`CONTRACTS.md` §2). The server holds no business logic,
has no tool that fires a real alert, and has no audio access.

## Run

Start the user backend first (`uvicorn user_backend.main:app --port 8000`). Then, from the repo root:

```bash
SILENTSIGNAL_EMAIL=demo@silentsignal.dev SILENTSIGNAL_PASSWORD=demo-password-123 \
  .venv/Scripts/python -m mcp_server.mcp_server
```

The server reads JSON-RPC on stdin and writes it on stdout. Logs go to stderr.

## Environment variables

| Var | Required | Meaning |
|---|---|---|
| `USER_BACKEND_URL` | no (default `http://127.0.0.1:8000`) | User backend base URL |
| `SILENTSIGNAL_TOKEN` | this, **or** email and password | An existing user bearer token. It is checked once via `GET /api/auth/me` |
| `SILENTSIGNAL_EMAIL` / `SILENTSIGNAL_PASSWORD` | | Used to log in once via `POST /api/auth/login` |

**Auth.** At startup the server trades the credentials for one backend session for one user.
Every tool call runs with that user's bearer token, so the backend's ownership checks keep all
data inside that user's account. If credentials are missing or rejected, or the backend can't be
reached, the process exits with code 1 and prints a clear message on stderr. If the token expires
(`USER_TOKEN_TTL_MINUTES`), restart the server. Hosted OAuth would replace this later, once the
transport moves off stdio.

## Connect Claude Desktop

Merge `claude_desktop_config.example.json` into Claude Desktop's config file
(`%APPDATA%\Claude\claude_desktop_config.json` on Windows) and change the paths and credentials.
`PYTHONPATH` must point to the repo root so `-m mcp_server.mcp_server` resolves. Restart Claude
Desktop, then try "what was my last alert about?" or "add my roommate as a backup contact".

## Tools → endpoints

| Tool | Backend call |
|---|---|
| `get_alert_history` | `GET /api/alerts?limit=&since=` |
| `get_current_status` | `GET /api/status` |
| `list_trusted_contacts` | `GET /api/contacts?redact_phone=true` (always redacted) |
| `add_trusted_contact` | `POST /api/contacts` |
| `set_codeword` / `set_cancelword` | `PUT /api/config/codeword` / `cancelword` (the backend runs the collision check) |
| `set_sensitivity` | `PUT /api/config/sensitivity` |
| `trigger_test_alert` | `POST /api/test-alert` with body `{"contact_id"}` only. Any client `message` is dropped. The backend always sends `TEST_ALERT_TEMPLATE` |
| `explain_last_alert` | `GET /api/alerts/latest/summary` |

When the backend returns a 4xx, its `detail` comes back as a readable tool error (`isError: true`).

## Tests

```bash
.venv/Scripts/python -m pytest tests/mcp_server -q
```

`test_mcp_live.py` starts a real backend on port 8040 and skips itself until the backend exists.
