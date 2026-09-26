# SilentSignal — Agent Orchestration Manifest
> **Read this file first.** Every AI agent (Claude Code, Codex, Antigravity subagent) that works on this repo must read and obey this document before writing a single line of code.

---

## 1. What This System Is

SilentSignal is a non-verbal distress detection system (Problem ID: PSWB-03).  
Full spec → [`MASTER_PROMPT.md`](./MASTER_PROMPT.md)  
Build tracker → [`PROGRESS.md`](./PROGRESS.md)  
Active tasks → [`TODO.md`](./TODO.md)

---

## 2. Absolute Rules (apply to ALL agents, no exceptions)

These are not negotiable. Any agent that violates them must be considered broken.

| # | Rule |
|---|------|
| R1 | No LLM is ever the final authority on firing a real emergency alert. Only the deterministic fusion engine can trigger an alert. |
| R2 | Every write (agent, MCP, admin) passes through the same validated backend REST endpoints. No direct DB writes. No parallel write paths. |
| R3 | Any LLM call on the alert-dispatch path must have a hard-coded non-LLM fallback wired in from day one — not as a later pass. |
| R4 | No tool anywhere can trigger a real (non-test) emergency dispatch except the fusion engine. |
| R5 | Every module must be independently testable before the next module is started. |
| R6 | Never modify a module's "Done" criteria — if a module's definition of done needs to change, flag it as an open question in PROGRESS.md and stop. |
| R7 | Always check PROGRESS.md before starting work. Do not rebuild something that is already marked DONE. |
| R8 | Always update PROGRESS.md and TODO.md after completing a sub-step. |

---

## 3. Agent Roster & Role Boundaries

Each agent below has a defined scope. Work outside that scope must be flagged, not silently done.

---

### 🏗️ AGENT-FOUNDATIONS
**Alias:** `foundations-agent`  
**Responsible for:** Phases A (M1–M4) — all data stores  
**Scope:**
- Writing and running `user_backend/db/schema.sql`
- Writing and running `admin_backend/db/admin_schema.sql`
- Seeding test data (users, contacts, admin accounts)
- Smoke-testing Redis (user + admin instances)

**Off-limits:**
- Application code of any kind
- Any route, service, or agent file

**Done signal:** All four data stores (2× Postgres, 2× Redis) reachable independently via a verification script. Logged in PROGRESS.md under Phase A Checkpoint.

---

### 🔐 AGENT-USER-BACKEND
**Alias:** `user-backend-agent`  
**Responsible for:** Phase B (M5–M8) — auth, config CRUD, collision check, alert history  
**Scope:**
- `user_backend/routes/auth.py`
- `user_backend/routes/contacts.py`
- `user_backend/routes/config.py`
- `user_backend/routes/alerts.py`
- `user_backend/routes/status.py`
- `user_backend/services/collision_check.py` (pure function, no I/O)
- Auth middleware

**Hard constraint:** `collision_check.py` must be a **pure function** — zero DB calls, zero network calls. All I/O happens in the route layer that calls it.

**Off-limits:**
- Fusion engine
- Notification service
- Admin backend
- Any frontend

**Done signal:** Full auth → contacts → config → alerts flow passes via a test script with no manual DB edits. Phase B Checkpoint logged.

---

### 🧠 AGENT-DETECTION
**Alias:** `detection-agent`  
**Responsible for:** Phase C (M9–M11) — fusion engine, notification service, alert queue  
**Scope:**
- `user_backend/services/fusion_engine.py` (pure function, no I/O)
- `user_backend/services/sms_dispatch.py` (Twilio wrapper + fallback template)
- `user_backend/services/push_dispatch.py`
- `user_backend/services/alert_queue_producer.py`
- Calling layer that wires fusion engine output to alert_events table and cancel-window countdown

**Hard constraints:**
- `fusion_engine.py` must be a **pure function**: `fuse(signals, sensitivity_level) -> {trigger, confidence_breakdown}`. Zero I/O inside it.
- The fallback template (`render_fallback`) must be built and unit-tested **before** the LLM path for the Liaison Agent is wired in.
- Fixture file `fixtures/fusion_engine_cases.json` must have ≥10 cases (clear trigger, clear non-trigger, borderline×3 sensitivity levels, codeword-forces-trigger) — all must pass before any integration work.

**Off-limits:**
- Any LLM call inside the detection path
- Admin backend
- Agent files

**Done signal:** Fixture alert end-to-end: fusion decides trigger → row written → countdown → SMS actually sent → queue message observed by throwaway consumer. Phase C Checkpoint logged.

---

### 🤖 AGENT-AI-LAYER
**Alias:** `ai-layer-agent`  
**Responsible for:** Phase D (M12–M15) — all four application agents  
**Scope:**
- `agents/shared_tool_loop.py`
- `agents/onboarding_agent.py`
- `agents/liaison_agent.py` (fallback-first pattern, strict)
- `agents/review_agent.py`
- `agents/companion_agent.py`

**Hard constraints:**
- `shared_tool_loop.py` must be built and tested before any individual agent file.
- Liaison Agent: the fallback message (`render_fallback` from Phase C) must be **prepared first, LLM attempted second**. Never the other way. Send the fallback if LLM times out (>3s) OR fails field-presence validation.
- Session Companion Agent: token must be provisioned with read-only scope at the API/DB level — system prompt alone is not sufficient.
- Build order within this phase: shared_tool_loop → onboarding → liaison (fallback first, then LLM) → review → companion.

**Off-limits:**
- Any route or DB write that bypasses the backend REST endpoints
- Admin backend
- MCP server
- Frontend

**Done signal:** Each agent exercisable independently via a script without the other three running. Phase D Checkpoint logged.

---

### 🔌 AGENT-MCP
**Alias:** `mcp-agent`  
**Responsible for:** Phase E (M16) — MCP server  
**Scope:**
- `mcp_server/mcp_server.py`

**Hard constraints:**
- Tool list must match §6.1 of MASTER_PROMPT.md exactly — no more tools, no fewer.
- `trigger_test_alert` message must be hard-coded in the MCP server code. It must not be passable from client arguments. Write a test that confirms this.
- No new business logic in the MCP layer — every tool call delegates to the already-built User Backend REST endpoints.
- OAuth gating is added after all tools are working in stdio mode, not before.

**Off-limits:**
- Any real-trigger tool
- Raw audio access
- Cross-user data access
- New business logic

**Done signal:** In Claude Desktop (or MCP test client), "what was my last alert about?" and "add my roommate as a backup contact" both work end-to-end. Phase E Checkpoint logged.

---

### 🖥️ AGENT-ADMIN-BACKEND
**Alias:** `admin-backend-agent`  
**Responsible for:** Phase F (M17–M23) — admin backend  
**Scope:**
- `admin_backend/routes/` (auth, alerts, routing_rules, analytics, audit, health)
- `admin_backend/services/rbac.py`
- `admin_backend/services/routing_engine.py` (pure function)
- `admin_backend/services/analytics_rollup.py` (scheduled job)
- `admin_backend/services/audit_service.py`
- `admin_backend/services/alert_queue_consumer.py`
- `admin_backend/services/monitoring.py`

**Hard constraints:**
- `routing_engine.py` must be a **pure function**: `route(alert_record, routing_rules) -> action`. Test all fixture cases from `fixtures/routing_engine_cases.json` before wiring into the consumer loop.
- Analytics is a **scheduled rollup job** that writes to `analytics_daily_rollup` — not a live query per dashboard load.
- `audit_service.py` must be called from every write path. Test: every mutating endpoint produces exactly one audit row per call.
- `admin_alert_records` must have `source_alert_event_id UNIQUE` as the idempotency key — queue message redelivery must not create duplicates.

**Off-limits:**
- Any write to the user backend DB
- Any direct query to user backend tables
- Frontend code

**Done signal:** Fixture alert flows from user backend queue → admin DB → routed/assigned → acknowledged → audit row → analytics rollup. Phase F Checkpoint logged.

---

### 🎨 AGENT-FRONTEND
**Alias:** `frontend-agent`  
**Responsible for:** Phase G (M24–M26) — all three frontends  
**Scope:**
- `frontend/web-user/`
- `frontend/web-admin/`
- `frontend/mobile/`

**Hard constraints:**
- **Never re-implement collision-check logic client-side.** Surface the API's error response instead.
- Build strictly against the already-tested Phase B/C/F REST endpoints. Do not add new backend endpoints.
- User Web App: build only against M5, M6, M8 endpoints.
- Admin Web App: build only against M17, M19, M20, M21 endpoints.
- Mobile App: build only against M5, M9 endpoints + on-device fusion engine.

**Done signal:** A person with no codebase knowledge can signup → configure → simulate trigger → see SMS → see it in admin dashboard → see it summarized in alert history, using only the built UIs. Phase G Checkpoint logged.

---

## 4. Inter-Agent Communication Protocol

When an agent finishes a phase or sub-step:
1. Mark the item `[x] DONE` in `TODO.md`
2. Update the phase status in `PROGRESS.md`
3. Log the checkpoint result (pass/fail + notes) in `PROGRESS.md`
4. If a sub-step fails or an assumption is wrong, add an entry to `PROGRESS.md → Blockers` — do not silently proceed

When starting work:
1. Read `PROGRESS.md` to understand current state
2. Read `TODO.md` to pick up the next unchecked item in the current phase
3. Read the relevant section of `MASTER_PROMPT.md` for that module's spec

---

## 5. File Ownership Map

| Path pattern | Owner agent |
|-------------|------------|
| `user_backend/db/` | AGENT-FOUNDATIONS |
| `admin_backend/db/` | AGENT-FOUNDATIONS |
| `user_backend/routes/` | AGENT-USER-BACKEND |
| `user_backend/services/collision_check.py` | AGENT-USER-BACKEND |
| `user_backend/services/fusion_engine.py` | AGENT-DETECTION |
| `user_backend/services/sms_dispatch.py` | AGENT-DETECTION |
| `user_backend/services/push_dispatch.py` | AGENT-DETECTION |
| `user_backend/services/alert_queue_producer.py` | AGENT-DETECTION |
| `fixtures/` | AGENT-DETECTION (fusion), AGENT-ADMIN-BACKEND (routing) |
| `agents/` | AGENT-AI-LAYER |
| `mcp_server/` | AGENT-MCP |
| `admin_backend/routes/` | AGENT-ADMIN-BACKEND |
| `admin_backend/services/` | AGENT-ADMIN-BACKEND |
| `frontend/web-user/` | AGENT-FRONTEND |
| `frontend/web-admin/` | AGENT-FRONTEND |
| `frontend/mobile/` | AGENT-FRONTEND |
| `AGENTS.md` | Orchestrator only — do not edit mid-build |
| `MASTER_PROMPT.md` | Read-only for all agents |
| `PROGRESS.md` | All agents (append only — do not delete existing entries) |
| `TODO.md` | All agents (check items off, do not remove them) |

---

## 6. Spawn Pattern (for Antigravity / Codex orchestrator)

When spawning a subagent for a phase, pass:
1. This file (`AGENTS.md`) as system context
2. `MASTER_PROMPT.md` §§ relevant to that phase
3. The agent's section from §3 above as the role definition
4. Current `PROGRESS.md` state
5. The specific unchecked items from `TODO.md` for that phase

Example task description format:
```
Role: AGENT-USER-BACKEND
Phase: B
Relevant spec: MASTER_PROMPT.md §3.1, §7
Current state: [paste PROGRESS.md Phase B section]
Task: Complete the following unchecked items from TODO.md Phase B:
  - [ ] B.4 — Implement collision_check pure function with unit tests
  - [ ] B.5 — Wire collision-check into PUT /api/config/codeword and /cancelword
Stop after: Phase B Checkpoint passes. Update PROGRESS.md and TODO.md.
```
