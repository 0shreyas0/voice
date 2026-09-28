# SilentSignal

SilentSignal is a mobile-first safety and distress alert system designed to detect non-verbal signs of danger and quietly notify trusted contacts when a user may be in trouble. The project focuses on a protected-session flow where the app listens for signal patterns such as voice stress, breathing changes, prolonged silence, and a configured codeword or cancelword. It then runs a deterministic fusion engine to decide if an emergency alert should be triggered and dispatches a silent SMS to trusted contacts.

This repository contains the complete system design, backend APIs, admin tooling, AI agents, queueing, and front-end surfaces for the concept.

- Spec: [MASTER_PROMPT.md](./MASTER_PROMPT.md)
- Interfaces and contracts: [CONTRACTS.md](./CONTRACTS.md)
- Live project status and checkpoints: [PROGRESS.md](./PROGRESS.md)
- Agent roles and project governance: [AGENTS.md](./AGENTS.md)

---

## 1. Problem and product goal

SilentSignal addresses the PSWB-03 problem: a person may be in a threatening or vulnerable context where they cannot safely trigger a visible alarm or manually send a call for help. The system is designed to support a non-verbal emergency workflow where subtle behavioral cues and a spoken safety code can quietly trigger an alert, allowing trusted contacts to receive a silent notification with the user’s last known location and an emergency summary.

Key product goals:
- Detect distress without forcing the user into an obvious panic action.
- Keep alert firing logic deterministic and auditable.
- Keep LLMs out of the final alert decision path.
- Support both user-facing safety setup and admin response operations.
- Keep emergency dispatch tied to verified contacts and safe configuration rules.

---

## 2. Proposed solution

The project uses a layered architecture with a strict separation of responsibilities:

1. Mobile app captures local signal data during a protected session.
2. The FastAPI user backend stores user config, contacts, safety words, and alert records.
3. A pure fusion engine evaluates the input signals against sensitivity thresholds.
4. If an alert is triggered, the backend starts a cancel window and dispatches SMS to trusted contacts.
5. The backend stores history, queue events, resolution status, and alert metadata.
6. The admin backend consumes alerts, routes them, and provides operational oversight.
7. AI agents support onboarding, liaison messaging, review summaries, and companion guidance, but they are never the authority that triggers a real emergency.

This design intentionally separates rule-based detection from LLM-driven messaging so that the actual decision to raise an alert is not left to a model.

---

## 3. Tech stack

### Core backend
- Python 3.12+
- FastAPI
- Pydantic
- PostgreSQL
- Redis
- Docker Compose

### Mobile and frontend
- Expo / React Native
- React
- Next.js
- TypeScript
- Tailwind / utility styling

### Messaging and AI
- Twilio Messaging API
- Google Gemini API via google-genai
- Redis Streams for alert queueing

### Infrastructure and operations
- Docker for local services and dev orchestration
- pytest for backend validation
- TypeScript test tooling for the mobile app

---

## 4. Architecture overview

### High-level system flow

```text
Mobile App / Web App
        |
        v
User Backend (FastAPI)
  - auth and sessions
  - contacts and OTP verification
  - safety config and codeword validation
  - alert events and dispatch orchestration
  - Redis queue producer
        |
        +--> Postgres (user data)
        +--> Redis (user cache + alert queue)
        +--> Twilio SMS provider
        +--> Gemini agents (message composition only)

        |
        v
Admin Backend (FastAPI)
  - queue consumer
  - routing engine
  - analytics rollup
  - audit trail
  - RBAC and operator workflows
        |
        +--> Postgres (admin DB)
        +--> Redis (admin cache)
```

### Design principles
- Deterministic alert decision path: the fusion engine decides whether the alert is real.
- Pure functions for domain logic wherever possible.
- Backend-authoritative state: no direct database writes from the front end or MCP layer.
- Verified-contact enforcement: emergency dispatch is limited to trusted contacts that have completed OTP verification.
- Separate concern boundaries: AI is used for communication support, not for real emergency triggers.

---

## 5. Project modules

```text
silentsignal/
├── AGENTS.md                     # agent roles and repo rules
├── CLAUDE.md                    # project context for Claude/Codex workflows
├── MASTER_PROMPT.md             # full product and engineering specification
├── CONTRACTS.md                 # API and integration contracts
├── PROGRESS.md                  # current build and checkpoint status
├── README.md                    # project overview and runbook
├── docker-compose.yml           # local Postgres + Redis containers
├── requirements.txt             # Python dependencies
├── pytest.ini                   # pytest configuration
├── .env                         # local environment variables
├── user_backend/                # user-facing app backend
│   ├── main.py
│   ├── auth.py
│   ├── config.py
│   ├── repo.py
│   ├── routes/
│   ├── services/
│   └── db/
├── admin_backend/               # operator/admin backend
│   ├── main.py
│   ├── routes/
│   ├── services/
│   └── db/
├── agents/                      # AI service and agent loop
│   ├── server.py
│   ├── shared_tool_loop.py
│   ├── onboarding_agent.py
│   ├── liaison_agent.py
│   ├── review_agent.py
│   └── backend_client.py
├── mcp_server/                  # MCP server tools for desktop clients
├── frontend/
│   ├── web-user/                # user dashboard and safety pages
│   ├── web-admin/               # operator dashboard
│   └── mobile/                  # Expo mobile app
├── fixtures/                    # fusion and routing test fixtures
├── scripts/                     # validation, checkpoints, recovery, and demo scripts
├── tests/                       # Python test suites
└── deprecated/                  # older prompt and experiment artifacts
```

---

## 6. Core workflows

### A. User safety setup workflow
1. User signs up or signs in.
2. User configures codeword and cancelword.
3. User adds trusted emergency contacts.
4. Each contact receives an OTP verification message.
5. Contact is verified before being used for emergency dispatch.
6. User configures sensitivity level and protected-session preferences.

### B. Detection workflow
1. User enters a protected session.
2. The mobile app listens for audio and safety signals.
3. Local signal data and codeword checks feed into the backend fusion engine.
4. The engine evaluates whether the alert should trigger.
5. The system starts a cancel window and pending alert state.
6. If the user does not cancel the alert, dispatch proceeds.

### C. Dispatch workflow
1. A pending alert is published to the queue.
2. The dispatch layer resolves the user’s active verified contacts.
3. SMS is sent via Twilio.
4. Dispatch history is stored in Postgres.
5. The system keeps a record of delivery status and contact resolution.

### D. Admin operation workflow
1. Admin receives or pulls alert events from the queue.
2. Routing rules decide priority, assignment, or escalation.
3. Analytics and audit services summarize incident data.
4. Operators review alert history and routing decisions.

### E. AI-support workflow
1. The onboarding agent helps the user set up their safety profile.
2. The liaison agent composes a message for a contact using the fallback template if the model fails or times out.
3. The review agent produces a summary after resolution.
4. These flows support communication but do not trigger real emergency alerts.

---

## 7. Safety and trust model

The project is designed to avoid false confidence or unsafe automation:
- LLMs do not trigger emergency actions.
- The fusion engine is the only authorized trigger path.
- Every alert state transition is persisted and auditable.
- Contact verification is required before emergency dispatch.
- The system has explicit cancel-window logic so a false trigger can be resolved.

---

## 8. Local development setup

### Prerequisites
- Docker
- Python 3.12+
- Node.js 20+
- Redis and Postgres available via Docker Compose

### 1. Install environment variables
Copy the example environment if present and fill in secrets:

```bash
cp .env.example .env
```

Set values for:
- `USER_JWT_SECRET`
- `ADMIN_JWT_SECRET`
- `INTERNAL_API_KEY`
- `GEMINI_API_KEY` (optional for AI features)
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_FROM_NUMBER`
- `SMS_DRY_RUN`

### 2. Start local services

```bash
docker compose up -d --wait
```

This starts:
- user Postgres on port 5442
- admin Postgres on port 5443
- user Redis on port 6389
- admin Redis on port 6390

### 3. Set up Python environment

```bash
python -m venv .venv
source .venv/bin/activate  # or .venv\Scripts\activate on Windows
pip install -r requirements.txt
```

### 4. Seed databases

```bash
python -m user_backend.db.seed
python -m admin_backend.db.seed
python scripts/verify_stores.py
```

---

## 9. Run the project

### User backend

```bash
source .venv/bin/activate
uvicorn user_backend.main:app --host 0.0.0.0 --port 8000 --reload
```

### Admin backend

```bash
source .venv/bin/activate
uvicorn admin_backend.main:app --host 0.0.0.0 --port 8001 --reload
```

### Agents service

```bash
source .venv/bin/activate
uvicorn agents.server:app --host 0.0.0.0 --port 8002 --reload
```

### User web app

```bash
cd frontend/web-user
npm install
npm run dev
```

### Admin web app

```bash
cd frontend/web-admin
npm install
npm run dev
```

### Mobile app

```bash
cd frontend/mobile
npm install
npx expo start --web
```

For Android/native testing, Expo can be used with Android Studio or a physical device, but real background phone-call capture is limited by OS platform rules and app permissions.

---

## 10. Testing and validation

### Python tests

```bash
source .venv/bin/activate
pytest -q
```

Selective validation:

```bash
pytest tests/user_backend/test_contacts.py tests/detection/test_dispatch_routes.py -q
```

### Live checks
Some flows require actual credentials and must be run intentionally:

```bash
pytest -m live -q
```

This is used for real Gemini and Twilio behavior only when configured correctly.

---

## 11. Important operational constraints

### Twilio
- SMS sending is configured through Twilio API credentials.
- `SMS_DRY_RUN=false` must be enabled for live sends.
- Twilio Trial accounts can only send to verified recipient numbers.
- This is a platform limit, not an app bug.

### Mobile background audio
- Native background phone-call capture is not available via generic third-party app APIs on iOS or Android.
- Real background emergency capture is realistically feasible only with a native Android foreground/background service path and required OS permissions.
- Expo Go is not sufficient for complete real-world call-audio capture.

### LLM behavior
- Gemini is used for message composition and summarization, not for final alert dispatch authority.
- If the API is unavailable or fails, the system falls back to deterministic templates.

---

## 12. Current project state

The repository currently includes:
- working user and admin backend services
- OTP verification flow for emergency contacts
- alert dispatch logic with verified-contact enforcement
- queued alert handling and admin routing
- web dashboard surfaces for user/admin experiences
- mobile-first app skeleton and platform-aware detection assumptions

The current direction is to keep the app mobile-first, backend-authoritative, and deterministic for emergency signal handling while keeping AI features scoped to communication and summary support.

---

## 13. Recommended next steps

1. Finish the user dashboard product pass for Home / Alerts / Contacts / History.
2. Validate the OTP verification flow end-to-end in the mobile app.
3. Confirm the Android native trigger path for real-world protected sessions.
4. Connect all services to real Twilio and production-safe environment values.
5. Test the full end-to-end alert flow from app trigger to admin routing and alert history.

---

## 14. References

- [MASTER_PROMPT.md](./MASTER_PROMPT.md)
- [CONTRACTS.md](./CONTRACTS.md)
- [PROGRESS.md](./PROGRESS.md)
- [AGENTS.md](./AGENTS.md)
- [docker-compose.yml](./docker-compose.yml)
- [user_backend/config.py](./user_backend/config.py)
- [user_backend/routes/contacts.py](./user_backend/routes/contacts.py)
- [user_backend/services/sms_dispatch.py](./user_backend/services/sms_dispatch.py)
