# SilentSignal

Non-verbal distress detection (problem PSWB-03). During a protected session the app listens for vocal stress,,
breathing irregularity, prolonged silence and a pre-set code word. When several signals agree — or the code word
is spoken — a deterministic fusion engine starts a silent cancel window, then texts the user's trusted contacts.
No LLM can fire an alert; LLMs only word messages (with a template fallback), summarize history, and help set up.

- Spec: [`MASTER_PROMPT.md`](./MASTER_PROMPT.md) · Interfaces: [`CONTRACTS.md`](./CONTRACTS.md) · Build state: [`PROGRESS.md`](./PROGRESS.md)

## Current state (2026-09-28)

- Backend + core detection flow are in place and verified in the repo.
- The current focus is on the product/UI pass: the user dashboard is being re-scoped to Home, Alerts, Contacts, and History, while Safe Places stays on the Home view.
- The mobile background trigger path is only feasible on Android when the app runs under a foreground service with the required permissions; Expo Go cannot do true background phone-call capture.
- The current implementation intent is mobile-first emergency flow with backend-authoritative trigger logic, not a browser-only fake trigger path.

## Services

| Service | Path | Port |
|---|---|---|
| User backend (FastAPI): auth, config, alerts, detection + fusion, dispatch, queue producer | `user_backend/` | 8000 |
| Admin backend (FastAPI, separate DB/Redis): RBAC, queue consumer, routing, analytics, audit, health | `admin_backend/` | 8001 |
| Agents service: Onboarding chat over HTTP | `agents/server.py` | 8002 |
| MCP server (stdio) for Claude Desktop | `mcp_server/` | — |
| User web app (Next.js + React) | `frontend/web-user/` | 5173 |
| Admin web app (Next.js + React) | `frontend/web-admin/` | 5174 |
| Mobile app (Expo; also runs in the browser) | `frontend/mobile/` | 8081 |
| Postgres ×2, Redis ×2 (user Redis also hosts the alert queue stream) | `docker-compose.yml` | 5442, 5443, 6389, 6390 |

## Setup

Prerequisites: Docker, Python 3.12+ (developed on 3.14), Node 20+.

```bash
cp .env.example .env
# In .env: replace USER_JWT_SECRET, ADMIN_JWT_SECRET, INTERNAL_API_KEY with values from
#   python -c "import secrets; print(secrets.token_urlsafe(32))"
# and add GEMINI_API_KEY (optional: TWILIO_* + SMS_DRY_RUN=false + TEST_SMS_TO for real texts).
docker compose up -d --wait
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt     # macOS/Linux: .venv/bin/python
.venv/Scripts/python -m user_backend.db.seed
.venv/Scripts/python -m admin_backend.db.seed
.venv/Scripts/python scripts/verify_stores.py               # Phase A checkpoint
```

## Run

Windows, everything at once (one window per service): `powershell -ExecutionPolicy Bypass -File scripts\start_all.ps1`

Gemini's free tier allows only 20 requests/day (5/minute) **per model**. For testing, set `GEMINI_MODEL=gemini-3.5-flash-lite` in `.env` (separate quota) or enable billing on the Google project.

Gemini calls per flow: **1 per alert** for the Liaison's messages (on `GEMINI_LIAISON_MODEL`, fast, because of its 3s deadline) + **1 per resolved alert** for the Incident Review summary (0 for test alerts) + **1 per onboarding chat message** when the saves succeed (2 when the model has to explain a rejected word). Detection, countdown and SMS never call Gemini.

Or one service per terminal:

```bash
.venv/Scripts/python -m uvicorn user_backend.main:app --port 8000
.venv/Scripts/python -m uvicorn admin_backend.main:app --port 8001
.venv/Scripts/python -m uvicorn agents.server:app --port 8002      # needs GEMINI_API_KEY
cd frontend/web-user  && npm install && npm run dev
cd frontend/web-admin && npm install && npm run dev
cd frontend/mobile    && npm install && npx expo start --web     # or `npx expo start` + Expo Go
```

MCP / Claude Desktop: see [`mcp_server/README.md`](./mcp_server/README.md).

Seeded logins:

| Role | Email | Password |
|---|---|---|
| User | `demo@silentsignal.dev` | `demo-password-123` |
| Operator | `operator@silentsignal.dev` | `operator-password-123` |
| Admin | `admin@silentsignal.dev` | `admin-password-123` |
| Super admin | `super@silentsignal.dev` | `super-password-123` |

## Tests and checkpoints

```bash
.venv/Scripts/python -m pytest -m "not live" -q           # all Python suites, no Gemini/Twilio calls
#   (agent integration tests also need a backend: uvicorn user_backend.main:app --port 8030, USER_BACKEND_URL=http://127.0.0.1:8030)
.venv/Scripts/python -m pytest -m live -q                 # real Gemini/Twilio calls (uses quota; texts only TEST_SMS_TO)
.venv/Scripts/python scripts/checkpoint_phase_b.py URL   # against a running user backend
.venv/Scripts/python scripts/checkpoint_phase_c.py       # starts its own server
.venv/Scripts/python scripts/checkpoint_phase_f.py
.venv/Scripts/python scripts/e2e_full_flow.py            # both backends + queue + agents, signup → admin → analytics
.venv/Scripts/python scripts/e2e_full_flow.py --with-llm # same, but with Gemini on (uses quota)
cd frontend/mobile && npm test
```

## Credentials and limitations

- **SMS** is dry-run (`delivery_status` = `unknown`) until `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are set **and** `SMS_DRY_RUN=false`. Verify real delivery with `TEST_SMS_TO=<your verified number>` + `pytest -m live` and `scripts/checkpoint_phase_c.py` (both text only that number; test contacts use fictional 555-01xx numbers).
- **LLM features** (Google Gemini) need `GEMINI_API_KEY`. Without it the Liaison Agent always sends the fallback template (by design), Incident Review writes no summary, and the agents service returns 503 (the mobile app falls back to a plain setup form).
- **Phone-call audio can't be captured** by third-party apps on iOS or Android. Detection runs during an in-app protected session using the microphone (e.g. call on speakerphone). Live transcripts for code-word detection work in the browser build (Web Speech API); native Expo Go sends audio levels only.
- **MCP auth** exchanges credentials for a scoped backend session at startup (stdio transport); hosted OAuth is a later upgrade.
- On Windows, use `127.0.0.1` rather than `localhost` for service-to-service URLs (`localhost` adds ~2 s per connection).
