# SilentSignal — Build Progress Tracker
> **Live document.** All agents append to this file after completing any phase or checkpoint. Never delete existing entries.  
> Last updated: 2026-09-26

---

## Legend

| Symbol | Meaning |
|--------|---------|
| ⬜ NOT STARTED | Phase not yet begun |
| 🔄 IN PROGRESS | Agent actively working on this phase |
| ✅ DONE | Phase checkpoint passed |
| ❌ BLOCKED | Cannot proceed — see Blockers section |

---

## Phase Overview

| Phase | Name | Modules | Status | Agent |
|-------|------|---------|--------|-------|
| A | Foundations | M1–M4 | ⬜ NOT STARTED | AGENT-FOUNDATIONS |
| B | User Backend Core | M5–M8 | ⬜ NOT STARTED | AGENT-USER-BACKEND |
| C | Detection + Dispatch | M9–M11 | ⬜ NOT STARTED | AGENT-DETECTION |
| D | AI Agents | M12–M15 | ⬜ NOT STARTED | AGENT-AI-LAYER |
| E | MCP Server | M16 | ⬜ NOT STARTED | AGENT-MCP |
| F | Admin Backend | M17–M23 | ⬜ NOT STARTED | AGENT-ADMIN-BACKEND |
| G | Frontends | M24–M26 | ⬜ NOT STARTED | AGENT-FRONTEND |

---

## Phase A — Foundations (M1–M4)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-FOUNDATIONS

### Sub-steps
- [ ] A.1 — Write `user_backend/db/schema.sql` and run against dev Postgres (M1)
- [ ] A.2 — Run seed script: insert test user, test contact, safety_config row; verify via SELECT (M1)
- [ ] A.3 — Write `admin_backend/db/admin_schema.sql` and run against separate Postgres (M2)
- [ ] A.4 — Seed super_admin, admin, operator accounts with hashed passwords (M2)
- [ ] A.5 — Stand up Redis (user backend); smoke-test SET/GET/TTL (M3)
- [ ] A.6 — Stand up Redis (admin backend, separate namespace); same smoke-test (M4)

### Checkpoint
> All four data stores reachable independently, no application code yet.

**Result:** —  
**Notes:** —

---

## Phase B — User Backend Core (M5–M8)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-USER-BACKEND  
**Depends on:** Phase A ✅

### Sub-steps
- [ ] B.1 — Implement POST /api/auth/signup, POST /api/auth/login with tests (M5)
- [ ] B.2 — Implement auth middleware; test no-token → 401, bad-token → 401 (M5)
- [ ] B.3 — Implement GET/POST /api/contacts, DELETE /api/contacts/{id}; test ownership scoping (M6)
- [ ] B.4 — Implement `collision_check(codeword, cancelword) -> (bool, reason)` as pure function with full unit tests (M7)
- [ ] B.5 — Wire collision-check into PUT /api/config/codeword and /cancelword; test 4xx on collision (M7)
- [ ] B.6 — Implement PUT /api/config/sensitivity (M6)
- [ ] B.7 — Implement POST/GET /api/alerts, GET /api/alerts/{id}, pagination; test with fixture rows (M8)

### Checkpoint
> Full auth → contacts → config → alerts flow via script, no manual DB edits.

**Result:** —  
**Notes:** —

---

## Phase C — Detection + Dispatch (M9–M11)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-DETECTION  
**Depends on:** Phase B ✅

### Sub-steps
- [ ] C.1 — Implement `fuse(signals, sensitivity_level) -> {trigger, confidence_breakdown}` as pure function (M9)
- [ ] C.2 — Write `fixtures/fusion_engine_cases.json` (≥10 cases); all fixtures pass (M9)
- [ ] C.3 — Wire calling layer: trigger=true → write alert_events row → cancel-window countdown → dispatch (M9)
- [ ] C.4 — Implement `send_sms`, `send_push` returning normalized `{status, provider_id, error}` (M10)
- [ ] C.5 — Test send_sms against Twilio sandbox; confirm real SMS on test phone (M10)
- [ ] C.6 — Implement alert-queue producer: publish `{alert_event_id, user_id, triggered_at, confidence_breakdown, location}` (M11)
- [ ] C.7 — Write throwaway consumer script; verify queue message appears (M11)

### Checkpoint
> Fixture alert end-to-end: fusion trigger → row written → countdown → SMS sent → queue message observed.

**Result:** —  
**Notes:** —

---

## Phase D — AI Agents (M12–M15)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-AI-LAYER  
**Depends on:** Phase C ✅

### Sub-steps
- [ ] D.1 — Build `agents/shared_tool_loop.py`: `run_agent(system_prompt, tools, tool_dispatch_fn, messages) -> str` (M12)
- [ ] D.2 — Build Onboarding Agent; test: good pair saves, colliding pair warns using real collision_check service (M12)
- [ ] D.3 — Build `render_fallback(user_name, timestamp, location_link) -> str` standalone function with unit test (M13)
- [ ] D.4 — Build Liaison Agent: fallback-first → LLM-second with 3s timeout + field-presence validator (M13)
- [ ] D.5 — Test Liaison Agent: forcibly break LLM call → fallback SMS sends, `used_fallback_template=true` logged (M13)
- [ ] D.6 — Test Liaison Agent: happy path → LLM succeeds → role-tailored message → `used_fallback_template=false` (M13)
- [ ] D.7 — Build Incident Review Agent as single completion call; test against §5.4 example in MASTER_PROMPT.md (M14)
- [ ] D.8 — Build Session Companion Agent with backend-scoped read-only token; test: write call → 403 from backend (M15)

### Checkpoint
> Each agent exercisable independently via a script, without the other three running.

**Result:** —  
**Notes:** —

---

## Phase E — MCP Server (M16)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-MCP  
**Depends on:** Phase D ✅

### Sub-steps
- [ ] E.1 — Scaffold `mcp_server/mcp_server.py` with exactly §6.1 tool schemas (no more, no less)
- [ ] E.2 — Implement each tool delegating to User Backend REST endpoints; no new business logic
- [ ] E.3 — Hard-code trigger_test_alert template; test: custom message arg passed → rejected
- [ ] E.4 — Test locally with stdio transport + Claude Desktop MCP config
- [ ] E.5 — Add OAuth gating; test: two OAuth sessions cannot see each other's alert history

### Checkpoint
> In Claude Desktop, "what was my last alert about?" and "add my roommate as a backup contact" both work end-to-end.

**Result:** —  
**Notes:** —

---

## Phase F — Admin Backend (M17–M23)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-ADMIN-BACKEND  
**Depends on:** Phase C ✅ (queue must be running)

### Sub-steps
- [ ] F.1 — Implement admin auth + RBAC middleware; test: operator token hits super_admin route → 403 (M17)
- [ ] F.2 — Implement alert-queue consumer; test: fixture message appears in admin DB within seconds (M18)
- [ ] F.3 — Implement Alert Management Service (acknowledge, status-update); test: status transitions + role gates (M19)
- [ ] F.4 — Implement `route(alert_record, routing_rules) -> action` as pure function; write `fixtures/routing_engine_cases.json` (M20)
- [ ] F.5 — Wire Routing Engine into consumer; test fixture cases (M20)
- [ ] F.6 — Implement Analytics Engine as scheduled rollup job; test: seed data → rollup → verify row (M21)
- [ ] F.7 — Implement `record_audit()` called from every write path; test: every mutating endpoint → one audit row (M22)
- [ ] F.8 — Implement health endpoints per dependency; test: stop Redis → /health/redis flips unhealthy (M23)

### Checkpoint
> Fixture alert: user queue → admin DB → routed → acknowledged → audit row → analytics rollup.

**Result:** —  
**Notes:** —

---

## Phase G — Frontends (M24–M26)

**Status:** ⬜ NOT STARTED
**Agent:** AGENT-FRONTEND  
**Depends on:** Phases B ✅ C ✅ F ✅

### Sub-steps
- [ ] G.1 — User Web App: signup/login screen (M24)
- [ ] G.2 — User Web App: contacts management (M24)
- [ ] G.3 — User Web App: codeword/cancelword setup, surface API collision errors (M24)
- [ ] G.4 — User Web App: sensitivity setting + alert history list + detail view (M24)
- [ ] G.5 — Admin Web App: operator login + dashboard (active alerts) (M25)
- [ ] G.6 — Admin Web App: alert detail + acknowledge action (M25)
- [ ] G.7 — Admin Web App: analytics view + audit log viewer (M25)
- [ ] G.8 — Mobile App: onboarding flow + protected-session screen (M26)
- [ ] G.9 — Mobile App: background detection loop + trigger/cancel/confirm UI (M26)
- [ ] G.10 — Mobile App: emergency dispatch (calls Phase C trigger path) (M26)

### Checkpoint
> No-codebase-knowledge person can: signup → configure → simulate trigger → see SMS → see in admin → see in history. UIs only.

**Result:** —  
**Notes:** —

---

## Blockers

> Any agent that cannot proceed appends here. Format: `[DATE] [AGENT] [MODULE] — description`.

*None yet.*

---

## Open Questions Status

> Pulled from MASTER_PROMPT.md §13. Update with decisions as they are made.

| # | Question | Status | Decision |
|---|----------|--------|----------|
| 1 | Push provider: FCM vs OneSignal? | ✅ DECIDED | FCM / Expo Push Notifications |
| 2 | Codeword storage: plaintext vs hashed? | ✅ DECIDED | Plaintext (1-day hackathon velocity) |
| 3 | MCP transport: stdio vs hosted? | ✅ DECIDED | stdio (demo-ready) |
| 4 | Fusion engine: on-device vs server-side? | ✅ DECIDED | **Hybrid**: Local on-device VAD & dB silence detection in RN Expo + server-side STT & multi-signal fusion in FastAPI |
| 5 | Message queue: Redis Streams vs RabbitMQ vs SQS? | ✅ DECIDED | Redis Streams (already provisioned) |

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:35: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:38: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:40: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:41: Refreshed Phase Overview table
