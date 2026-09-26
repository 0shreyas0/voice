# SilentSignal — Master Build Prompt
> **ID:** PSWB-03 | **Status:** Build-ready spec for Claude Code  
> **Scope:** Detection engine + Agentic layer + MCP Server + User Backend + Admin Backend + Frontends

---

## MODULE INDEX

| # | Module | Jump-to |
|---|--------|---------|
| P | Problem Statement | §P |
| 0 | Non-Negotiables & Build Order | §0 |
| 1 | Merged System Architecture | §1 |
| 2 | Module Inventory & Done Criteria | §2 |
| 3 | Database Schema (Complete) | §3 |
| 4 | Step-by-Step Build Sequence | §4 |
| 5 | Agent Specifications | §5 |
| 6 | MCP Server Specification | §6 |
| 7 | Backend REST Endpoints | §7 |
| 8 | Robustness Requirements | §8 |
| 9 | Safety Guardrail Checklist | §9 |
| 10 | Environment Variables | §10 |
| 11 | File Structure | §11 |
| 12 | Demo Script | §12 |
| 13 | Open Questions | §13 |

---

## P. Problem Statement

**Problem ID:** PSWB-03  
**Title:** Non-Verbal Distress Detection via Voice Pattern Analysis

**Core Problem:**  
Pressing a panic button is often impossible during real danger. People need a way to silently signal distress without any obvious action.

**Solution:**  
A voice-based distress detection system that continuously analyzes voice input during a phone call for:
- Significant changes in speech patterns
- Unusual vocal stress
- Breathing irregularities
- Prolonged silence
- Pre-configured code-word phrases

When multiple indicators converge, the system **discreetly triggers a silent alert** to pre-authorized emergency contacts — without interrupting the conversation.

**Key Capabilities:**
- Web dashboard to configure trusted contacts, code words, alert preferences, and review history
- On-device (local) voice feature processing where possible for privacy
- Multi-signal fusion with configurable sensitivity to minimize false alarms

---

## 0. Non-Negotiables & Build Order

### Absolute Rules (apply everywhere, no exceptions)

> These rules govern every agent, every MCP tool, every admin action, and every backend write in this system.

1. **No LLM is ever the final authority on firing a real emergency alert.** Only the deterministic fusion engine can flip a session from "monitoring" to "alert triggered."
2. **Every write passes through the same validated backend layer** — agents, MCP tools, and admin actions all call the same REST endpoints. No parallel write paths. No direct DB writes.
3. **Any LLM call on the alert-dispatch path must have a hard-coded, non-LLM fallback template** wired in from day one, not as a later hardening pass.
4. **No tool anywhere can trigger a real (non-test) emergency dispatch** except the deterministic fusion engine itself.
5. **Every module must be independently testable** — if a module can't be exercised without three other modules running, split it further.

### Build Order (do not skip ahead)

```
Phase A → Foundations         (data stores)
Phase B → User Backend Core   (auth, config, alerts)
Phase C → Detection + Dispatch (fusion engine, notifications, queue)
Phase D → Agents              (onboarding, liaison, review, companion)
Phase E → MCP Server
Phase F → Admin Backend       (RBAC, routing, analytics, audit, monitoring)
Phase G → Frontends           (user web, admin web, mobile)
```

**Rationale for ordering:**
1. Config DB + CRUD endpoints — foundation everything else reads/writes from
2. Onboarding Agent — lowest risk, proves the tool-calling pattern
3. Contact Liaison Agent — touches real-world side effects, build fallback *first*
4. Incident Review Agent — pure summarization, no side effects, safe quick win
5. Session Companion Agent — read-only, cosmetic, cut first if time is short
6. MCP Server — wraps the now-stable backend contract

---

## 1. Merged System Architecture

```
┌─────────────────────────── USER SIDE ───────────────────────────┐
│                                                                   │
│  📱 Mobile App                      💻 User Web App              │
│  - monitoring, voice input           - account, contacts          │
│  - stress/breathing/silence/         - codeword/cancelword config │
│    codeword detection                - sensitivity config          │
│  - emergency trigger                 - alert history              │
│  - location capture                  - device management          │
│                                                                   │
└─────────────┬──────────────────────────────┬────────────────────┘
              │                              │
              ▼                              ▼
     ┌─────────────────────────────────────────────────┐
     │              USER BACKEND (FastAPI/Node)          │
     │  - auth, profile mgmt, config mgmt               │
     │  - device sync, session mgmt                     │
     │  - alert history mgmt                            │
     │  - fusion & detection engine (deterministic)     │
     └───┬───────────────┬──────────────┬──────────────┘
         │               │              │
         ▼               ▼              ▼
   ┌──────────┐   ┌────────────┐  ┌───────────────────┐
   │ Postgres  │   │  Redis     │  │ Notification Svc   │
   │ (profiles,│   │ (sessions, │  │ (push/SMS/call via │
   │ config,   │   │ detection  │  │  Twilio/FCM)       │
   │ contacts, │   │ state,     │  └─────────┬──────────┘
   │ alerts)   │   │ alert state)│            │
   └──────────┘   └────────────┘            ▼
                                      👤 Trusted Contact
         │
         │ alert event published ▼
         ▼
   ┌─────────────────────────────────────────────────────┐
   │                  ALERT QUEUE (message queue)          │
   └─────────────────────┬───────────────────────────────┘
                          ▼
   ┌─────────────────────────────────────────────────────┐
   │             ADMIN BACKEND (separate service)          │
   │  - RBAC (super_admin / admin / operator)              │
   │  - Alert Management Service                           │
   │  - Routing Engine (assign / escalate / by location    │
   │    or severity)                                       │
   │  - Analytics Engine                                   │
   │  - Audit Service                                      │
   │  - System Monitoring Service                          │
   └───┬─────────────┬─────────────┬──────────────┬──────┘
       ▼             ▼             ▼              ▼
  ┌─────────┐  ┌──────────┐  ┌────────────┐  ┌─────────────────┐
  │Postgres │  │  Redis   │  │ 🖥️ Admin   │  │ 🚨 Emergency    │
  │(admin   │  │(operator │  │  Web App   │  │  Services       │
  │accts,   │  │sessions, │  │(dashboard, │  │(escalation      │
  │audit,   │  │real-time │  │ alerts,    │  │ target when     │
  │routing  │  │alert     │  │ routing,   │  │ routing rule    │
  │rules)   │  │updates)  │  │ analytics) │  │ fires)          │
  └─────────┘  └──────────┘  └────────────┘  └─────────────────┘

┌──────────── AGENTIC + MCP LAYER (sits beside User Backend) ──────────────┐
│  Onboarding Agent      → writes via User Backend config endpoints         │
│  Session Companion     → reads (read-only token) fusion state via Redis   │
│  Contact Liaison Agent → triggered by fusion engine → calls Notif. Svc   │
│  Incident Review Agent → reads resolved alert_events → writes summary    │
│  MCP Server            → wraps same User Backend REST endpoints, OAuth    │
└──────────────────────────────────────────────────────────────────────────┘
```

### Structural Key Decisions

- **Admin backend is a separate service** from the user backend. They communicate only through the alert queue (one direction: user backend → queue → admin backend) and use their own Postgres/Redis instances.
- **Admin going down does not affect live detection or alerting.** The user backend's notification path is fully independent of the admin backend.
- **The admin side is an ops/monitoring layer**, not a dependency the detection path needs at trigger time.

### Interface Summary

| Interface | User Role | Primary Function |
|-----------|-----------|-----------------|
| 📱 Mobile App | End User | Protection, detection, alerts, on-device safety settings |
| 💻 User Web App | End User | Account, contacts, preferences, history, configuration |
| 🖥️ Admin Web App | Admin / Operator | System monitoring, alert routing, analytics, administration |

---

## 2. Module Inventory & Done Criteria

> Build and verify each module in the order listed. Each module's "Done" criteria is a concrete test, not a vibe check.

| # | Module | Depends On | Inputs | Outputs | "Done" Means |
|---|--------|------------|--------|---------|--------------|
| M1 | Postgres schema (user side) | none | schema.sql | tables created, migrations run | `psql` shows all tables; seed script inserts test user + contact without error |
| M2 | Postgres schema (admin side) | none | admin_schema.sql | tables created | Separate DB/schema verified reachable independently of M1 |
| M3 | Redis (user side) | none | redis config | running instance | SET/GET a test key with TTL from a script |
| M4 | Redis (admin side) | none | redis config | running instance | Same as M3, separate instance/namespace |
| M5 | User backend: auth | M1 | signup/login requests | JWT/session token | Script can sign up, log in, hit protected route, get 401 without token |
| M6 | User backend: config CRUD | M5 | contact/codeword/sensitivity payloads | DB rows | Each endpoint has passing unit tests incl. validation-failure cases |
| M7 | Collision-check service | M6 | codeword + cancelword strings | pass/fail + reason | Tests cover: generic-word rejection, phonetic-collision rejection, valid-pair acceptance |
| M8 | User backend: alert history CRUD | M1 | alert event data | stored/retrieved alert rows | Can create, fetch, and paginate a fake alert via API |
| M9 | Fusion & detection engine | M6, M8, M3 | audio stream / mock signals | trigger/no-trigger + confidence breakdown | Given fixture mock signals, produces correct decision for each (deterministic, zero LLM calls) |
| M10 | Notification service wrapper | M9 (event schema only) | contact + message + channel | delivery confirmation or error | Can send real test SMS via Twilio sandbox and mocked push, independent of fusion engine |
| M11 | Alert queue producer (user backend) | M9 | resolved/triggered alert event | message published to queue | Message appears in queue when test alert event is created (verified by standalone consumer script) |
| M12 | Onboarding Agent | M6, M7 | chat turns | tool calls → M6 endpoints | Manual test hits collision-warning path and successful-save path |
| M13 | Contact Liaison Agent + fallback | M10 | trigger event + contact list | sent messages, dispatch log rows | Fallback path passes with LLM call forcibly disabled, before LLM path is wired in |
| M14 | Incident Review Agent | M8 | resolved alert event data | summary_text string | Given example input (§5.4), produces comparably-shaped 1–3 sentence summary |
| M15 | Session Companion Agent | M9 (read path only) | status question | status answer | Attempting a write call with this agent's token returns 403 |
| M16 | MCP server | M6, M8, M10 (test-alert only) | MCP tool calls | backend responses | Tool list matches §6.1 exactly; trigger_test_alert cannot send a non-test message under any input |
| M17 | Admin backend: RBAC | M2 | admin login | role-scoped token | Operator token cannot hit super_admin-only route (403 test) |
| M18 | Alert queue consumer (admin side) | M11, M2 | queued alert message | stored admin-side alert record | Message published in M11 test also appears, transformed, in admin DB |
| M19 | Admin backend: Alert Management Service | M18 | alert records | acknowledge/status-update actions | Operator can acknowledge alert and status persists |
| M20 | Admin backend: Routing Engine | M18, M17 | alert + routing rules | assignment to operator or escalation event | Given fixture rule set, correctly assigns/escalates for each fixture case |
| M21 | Admin backend: Analytics Engine | M18 | historical alert data | aggregate stats | One sample query returns correct counts against seeded data |
| M22 | Admin backend: Audit Service | M17, M19, M20 | admin/operator actions | audit log rows | Every write action in M19/M20 produces exactly one audit row |
| M23 | Admin backend: System Monitoring Service | all backend services | health-check pings | health status per service | Deliberately-stopped dependency shows as unhealthy within configured check interval |
| M24 | User Web App (frontend) | M5, M6, M8 | user interactions | API calls to M5/M6/M8 | Can complete signup → add contact → set codeword → view empty alert history, end to end |
| M25 | Admin Web App (frontend) | M17, M19, M20, M21 | operator interactions | API calls to M17/M19/M20/M21 | Operator can log in, see seeded alert, acknowledge it, see it in analytics |
| M26 | Mobile App | M5, M9 | mic/sensor input | trigger events sent to backend | Can run detection loop against mock audio fixtures and correctly call backend on trigger |

---

## 3. Database Schema (Complete)

### 3.1 User-side Postgres
> Owns: profiles, config, contacts, alerts, sessions

```sql
-- Users
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Devices (for sync / push targeting)
CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    device_type TEXT CHECK (device_type IN ('ios','android','web')),
    push_token TEXT,
    last_seen_at TIMESTAMPTZ DEFAULT now()
);

-- Trusted contacts
CREATE TABLE trusted_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    role TEXT, -- 'primary' | 'secondary' | 'workplace' | 'other'
    priority_order INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Safety config
CREATE TABLE safety_config (
    user_id UUID PRIMARY KEY REFERENCES users(id),
    codeword TEXT,
    cancelword TEXT,
    sensitivity_level TEXT CHECK (sensitivity_level IN ('low','medium','high')) DEFAULT 'medium',
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Alert / incident log
CREATE TABLE alert_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    triggered_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    resolution TEXT CHECK (resolution IN ('cancelled','confirmed','contact_acknowledged','timed_out')),
    confidence_breakdown JSONB, -- {stress, breathing, silence_seconds, codeword_used}
    location_lat DOUBLE PRECISION,
    location_lng DOUBLE PRECISION,
    is_test BOOLEAN DEFAULT false,
    summary_text TEXT,            -- filled in by Incident Review Agent
    queue_published_at TIMESTAMPTZ -- set when M11 successfully publishes to queue
);

-- Per-contact dispatch log
CREATE TABLE alert_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_event_id UUID NOT NULL REFERENCES alert_events(id),
    contact_id UUID NOT NULL REFERENCES trusted_contacts(id),
    message_sent TEXT NOT NULL,
    sent_via TEXT CHECK (sent_via IN ('sms','push','call')),
    sent_at TIMESTAMPTZ DEFAULT now(),
    used_fallback_template BOOLEAN DEFAULT false,
    contact_reply TEXT,
    delivery_status TEXT CHECK (delivery_status IN ('sent','delivered','failed','unknown')) DEFAULT 'unknown'
);

-- Sessions (if not using a managed auth provider)
CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id),
    token_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
);
```

### 3.2 Admin-side Postgres
> Owns: admin accounts, roles, routing rules, audit, analytics rollups  
> **Separate DB or at minimum a separate schema.** Ensures admin outage never affects the live user backend write path.

```sql
-- Admin/operator accounts
CREATE TABLE admin_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT CHECK (role IN ('super_admin','admin','operator')) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Mirrored alert records (populated by queue consumer, M18)
-- NOT a foreign key into the user DB — these are separate services
CREATE TABLE admin_alert_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_alert_event_id UUID NOT NULL UNIQUE, -- idempotency key; matches alert_events.id from user DB
    user_id UUID NOT NULL,                       -- opaque reference, no FK across DBs
    triggered_at TIMESTAMPTZ NOT NULL,
    confidence_breakdown JSONB,
    location_lat DOUBLE PRECISION,
    location_lng DOUBLE PRECISION,
    status TEXT CHECK (status IN ('new','assigned','acknowledged','escalated','closed')) DEFAULT 'new',
    assigned_operator_id UUID REFERENCES admin_accounts(id),
    received_at TIMESTAMPTZ DEFAULT now()
);

-- Routing rules
CREATE TABLE routing_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    rule_type TEXT CHECK (rule_type IN (
        'assign_available_operator',
        'escalate_unacknowledged',
        'route_by_location',
        'route_by_severity'
    )) NOT NULL,
    config JSONB NOT NULL, -- e.g. {"timeout_seconds": 120}
    priority INT DEFAULT 0,
    active BOOLEAN DEFAULT true
);

-- Audit log
CREATE TABLE audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NOT NULL REFERENCES admin_accounts(id),
    action TEXT NOT NULL,        -- e.g. 'acknowledge_alert', 'update_routing_rule'
    target_type TEXT NOT NULL,   -- e.g. 'admin_alert_records'
    target_id UUID,
    details JSONB,
    occurred_at TIMESTAMPTZ DEFAULT now()
);

-- Precomputed analytics rollups (refreshed periodically, not live-computed per request)
CREATE TABLE analytics_daily_rollup (
    day DATE PRIMARY KEY,
    total_alerts INT,
    alerts_cancelled INT,
    alerts_confirmed INT,
    alerts_escalated INT,
    avg_resolution_seconds NUMERIC
);
```

---

## 4. Step-by-Step Build Sequence

> Build and verify each sub-step before moving to the next. Hand one phase (or sub-step) per work session to Claude Code.

### Phase A — Foundations (M1–M4)
1. Write `backend/db/schema.sql` (§3.1). Run against local/dev Postgres.
2. Write seed script: insert one test user, one test contact, one `safety_config` row. Run it, confirm via `SELECT`.
3. Write `admin_backend/db/admin_schema.sql` (§3.2) against a **separate** Postgres connection string.
4. Seed one `super_admin`, one `admin`, one `operator` account. Hash passwords — no plaintext even in seed data.
5. Stand up Redis (user backend). Smoke-test: `SET key value EX 30`, `GET key`, confirm expiry.
6. Stand up second Redis (admin backend, separate DB index). Same smoke-test.

> **Checkpoint:** All four data stores reachable independently, no application code yet. Do not proceed until this passes.

### Phase B — User Backend Core (M5–M8)
1. Implement `POST /api/auth/signup`, `POST /api/auth/login`. Tests: valid signup, duplicate email rejected, login returns valid token, wrong password rejected.
2. Implement auth middleware. Tests: no token → 401, garbage token → 401.
3. Implement `GET/POST /api/contacts`, `DELETE /api/contacts/{id}`. Tests: add, list, delete, **ownership scoping** (user A cannot delete user B's contact — write this test explicitly).
4. Implement `collision_check(codeword, cancelword) -> (bool, reason)` as a **pure function** (no DB, no network). Unit tests first: exact match, near-phonetic match, generic-word rejection, valid distinct pair passes.
5. Wire collision-check into `PUT /api/config/codeword` and `/cancelword`. Test: colliding pair returns 4xx with reason string, not silent failure.
6. Implement `PUT /api/config/sensitivity`.
7. Implement `POST/GET /api/alerts`, `GET /api/alerts/{id}`, pagination via `?since=&limit=`. Test with fixture alert rows.

> **Checkpoint:** Full auth → contacts → config → alerts flow via script, no manual DB edits required.

### Phase C — Detection + Dispatch Path (M9–M11)
1. Implement fusion engine as a **pure function**: `fuse(signals, sensitivity_level) -> {trigger: bool, confidence_breakdown: {...}}`. Zero I/O inside the function.
2. Write ~10 fixture input/output pairs: clear trigger, clear non-trigger, borderline at each sensitivity level, codeword-forces-trigger regardless of other scores. All must match before moving on.
3. Wire the calling layer: on `trigger=true`, write `alert_events` row, start cancel-window countdown. Only after countdown expires without cancel-word → dispatch.
4. Implement notification service: `send_sms(to, message)`, `send_push(device_token, payload)`, each returning `{status, provider_id, error}`.
5. Test `send_sms` against Twilio sandbox — confirm a real message arrives on a test phone.
6. Implement alert-queue producer: publish `{alert_event_id, user_id, triggered_at, confidence_breakdown, location}` to queue.
7. Write a standalone throwaway consumer script that just prints queue messages (verifies M11 before admin backend exists).

> **Checkpoint:** Fixture alert end-to-end: fusion decides trigger → row written → countdown → SMS sent → queue message observed by throwaway consumer.

### Phase D — Agents (M12–M15)
1. Build `agents/shared_tool_loop.py`: `run_agent(system_prompt, tools, tool_dispatch_fn, messages) -> str`, wrapping the Anthropic tool-use loop.
2. Build Onboarding Agent using shared loop + tools from §5.1. Manually test: (a) good codeword/cancelword pair → confirms saved; (b) colliding pair → agent warns using actual collision_check service via tool dispatch.
3. Build SMS fallback template as a standalone function: `render_fallback(user_name, timestamp, location_link) -> str`. Unit test: all three fields present in output.
4. Build Liaison Agent's dispatch path: **prepare the fallback message first**, then try to replace with LLM output if it succeeds within 3s timeout AND passes field-presence validator. If either fails → send the already-prepared fallback.
5. Test with forcibly broken LLM call: fallback SMS sends, `used_fallback_template=true` recorded.
6. Test happy path: LLM succeeds, role-tailored message, required fields present, `used_fallback_template=false`.
7. Build Incident Review Agent as a single completion call (no tool loop). Test against §5.4 example.
8. Build Session Companion Agent with a **backend-scoped read-only token** (not just prompt-enforced). Test: write call with this token → 403 from backend.

> **Checkpoint:** Each of the four agents exercisable independently via a script, without the other three running.

### Phase E — MCP Server (M16)
1. Scaffold `mcp_server/mcp_server.py` per §6.2, listing exactly the tools from §6.1 — no more, no less.
2. Implement each tool by calling already-built User Backend REST endpoints. No new business logic in the MCP layer.
3. Hard-code `trigger_test_alert` template in MCP server code (not passable from client). Test: custom message argument passed → ignored/rejected.
4. Test locally with stdio transport and Claude Desktop's MCP config before adding OAuth.
5. Add OAuth gating: exchange token at connection time, scope all calls to that user's ID. Test: two OAuth sessions cannot see each other's `get_alert_history`.

> **Checkpoint:** In Claude Desktop, "what was my last alert about?" and "add my roommate as a backup contact" both work end-to-end against the real backend.

### Phase F — Admin Backend (M17–M23)
1. Implement admin auth + RBAC middleware (super_admin / admin / operator). Test: operator token hits super_admin-only route → 403.
2. Implement alert-queue consumer: subscribe to queue from Phase C, write each message into `admin_alert_records`. Test: fixture message on user side appears in admin DB within seconds.
3. Implement Alert Management Service: `PATCH /admin/alerts/{id}/acknowledge`, `PATCH /admin/alerts/{id}/status`. Test: status transitions persist; role gates enforced.
4. Implement Routing Engine as a **pure function**: `route(alert_record, routing_rules) -> action`. Test all fixture cases before wiring into live consumer loop.
5. Wire Routing Engine into consumer: after record is written, immediately run routing and apply action.
6. Implement Analytics Engine as a **scheduled rollup job** (writes `analytics_daily_rollup` table — not a live query per dashboard load). Test: seed fixture alerts, run rollup, confirm row matches expected aggregates.
7. Implement Audit Service as a single shared function `record_audit(actor_id, action, target_type, target_id, details)` called from every write path. Test: every mutating admin endpoint produces exactly one audit row per call.
8. Implement System Monitoring Service: `/health/postgres`, `/health/redis`, `/health/queue`, aggregate `/health`. Test: stop Redis → `/health/redis` flips to unhealthy within configured poll interval.

> **Checkpoint:** Fixture alert flows: admin DB record created → routed/assigned → visible via API → acknowledgeable → produces audit row → reflected in next analytics rollup.

### Phase G — Frontends (M24–M26)
1. **User Web App:** Build against Phase B/C endpoints only. Sequence: signup/login → contacts management → codeword/cancelword setup (surface collision errors from API) → sensitivity setting → alert history list + detail view.
2. **Admin Web App:** Build against Phase F endpoints only. Sequence: operator login → dashboard (active alerts) → alert detail + acknowledge → routing rules view → analytics (reads rollup table) → audit log viewer.
3. **Mobile App:** Build against Phase B/C endpoints + on-device fusion engine. Sequence: onboarding (agent chat or plain form fallback) → protected-session screen → background detection loop → trigger/cancel/confirm UI → emergency dispatch.

> **Checkpoint:** A person with no prior codebase knowledge can signup → configure → simulate trigger → see SMS → see it in admin dashboard → see it summarized in alert history, using only the built UIs, no direct API calls.

---

## 5. Agent Specifications

> All agents use the Anthropic API with a plain `tool_use` loop (no LangGraph/CrewAI).  
> **Model:** Claude Sonnet for all four agents; swap to Haiku for Session Companion if latency matters more than reasoning quality.

### 5.1 Onboarding Agent

**Purpose:** Help the user configure code word, cancel word, trusted contacts, and sensitivity through natural conversation.

**System Prompt:**
```
You are the setup assistant for SilentSignal, a personal safety app. Your only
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
- You have no ability to trigger, cancel, or test alerts. Do not imply you do.
```

**Tools:**
```json
[
  {
    "name": "add_contact",
    "description": "Add a trusted contact to the user's account.",
    "input_schema": {
      "type": "object",
      "properties": {
        "name": {"type": "string"},
        "phone": {"type": "string"},
        "role": {"type": "string", "enum": ["primary", "secondary", "workplace", "other"]}
      },
      "required": ["name", "phone"]
    }
  },
  {
    "name": "set_codeword",
    "description": "Set the user's distress code word after collision checks have passed.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_cancelword",
    "description": "Set the user's cancel word after collision checks have passed.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_sensitivity",
    "description": "Set detection sensitivity level.",
    "input_schema": {
      "type": "object",
      "properties": {"level": {"type": "string", "enum": ["low", "medium", "high"]}},
      "required": ["level"]
    }
  }
]
```

**Failure handling:** If a tool call fails (e.g. duplicate phone), surface the backend's error message conversationally. Do not retry silently more than once.

---

### 5.2 Session Companion Agent (read-only)

**Purpose:** Answer status questions during an active protected session. Cannot modify anything.

**System Prompt:**
```
You are a status companion during an active SilentSignal protected session.
You can answer questions about current settings and status only. You have
NO tools that write, trigger, cancel, or modify anything. If asked to change
a setting or cancel/trigger an alert, tell the user you can't do that from
here and point them to the setup flow or the app's cancel gesture/code word.
```

**Tools:**
```json
[
  {
    "name": "get_current_status",
    "description": "Get whether protection is active and current sensitivity level.",
    "input_schema": {"type": "object", "properties": {}}
  }
]
```

> **CRITICAL:** This agent's backend token must be provisioned at the DB/API-key level with read-only scope — not just stated in the system prompt. A prompt injection during the session (e.g. malicious audio transcript) must not be able to escalate it to write scope.

---

### 5.3 Contact Liaison Agent

**Purpose:** After the deterministic fusion engine confirms a real distress event and the cancel window expires, compose and send the outbound message to each trusted contact.

**System Prompt:**
```
You are triggered only after the deterministic fusion engine has confirmed a
real distress event and the cancel window has expired. Your job is to compose
the outbound message to each trusted contact, tailored by their role:
- primary contacts: full detail (location link, timestamp, brief description
  of what was detected, optionally an audio snippet reference)
- secondary/workplace contacts: shorter, more discreet wording, no audio
  reference, still includes location and timestamp

Hard requirements for every message, regardless of tailoring:
- Must always include: user's name, timestamp, and a location link.
- Must never omit these even if asked to shorten the message further.
- Do not speculate beyond what the confidence_breakdown data actually shows.

You may hold one short follow-up exchange with a contact who replies, to
relay a clarifying question, but you cannot change the alert's status
(cancelled/confirmed) yourself — only append the contact's reply to the log
via log_contact_reply.
```

**Tools:**
```json
[
  {
    "name": "send_sms",
    "description": "Send the composed alert message to a contact via SMS.",
    "input_schema": {
      "type": "object",
      "properties": {
        "contact_id": {"type": "string"},
        "message": {"type": "string"}
      },
      "required": ["contact_id", "message"]
    }
  },
  {
    "name": "send_push",
    "description": "Send a push notification to a contact's device, if registered.",
    "input_schema": {
      "type": "object",
      "properties": {
        "contact_id": {"type": "string"},
        "message": {"type": "string"}
      },
      "required": ["contact_id", "message"]
    }
  },
  {
    "name": "escalate_to_next_contact",
    "description": "If highest-priority contact is unreachable/unresponsive, notify the next contact in priority order.",
    "input_schema": {
      "type": "object",
      "properties": {"alert_event_id": {"type": "string"}},
      "required": ["alert_event_id"]
    }
  },
  {
    "name": "log_contact_reply",
    "description": "Record a contact's reply text against the alert dispatch log.",
    "input_schema": {
      "type": "object",
      "properties": {
        "dispatch_id": {"type": "string"},
        "reply_text": {"type": "string"}
      },
      "required": ["dispatch_id", "reply_text"]
    }
  }
]
```

**Fallback Template (non-negotiable — build this first, before the LLM path):**
```
SilentSignal Alert: {user_name} may need help. Detected at {timestamp}.
Location: {location_link}. This is an automated safety alert.
```

> Build the fallback as standalone function `render_fallback(user_name, timestamp, location_link) -> str`.  
> Have it **ready in hand** before attempting the LLM call.  
> Replace with LLM output only if: (a) LLM call succeeds within 3s timeout, AND (b) output passes a field-presence validator.  
> If either condition fails → send the already-prepared fallback and set `used_fallback_template=true`.

---

### 5.4 Incident Review Agent

**Purpose:** Write a short, plain-language, factual summary of a resolved alert event for the user's history page.

**System Prompt:**
```
You write a short, plain-language, factual summary of a resolved SilentSignal
alert event for the user's history page. Input is structured event data
(confidence breakdown, timestamps, which signals fired, resolution type).
Output is 1-3 sentences, past tense, no speculation beyond the given data,
no alarmist language — factual and calm, since the user reading this may
have just been through something frightening.
```

**Tools:** None. Single completion call over structured input; no tool-use loop.

**Example:**
```json
Input:
{
  "triggered_at": "2026-09-26T21:42:00+05:30",
  "confidence_breakdown": {
    "stress": 0.82,
    "breathing": 0.6,
    "silence_seconds": 14,
    "codeword_used": false
  },
  "resolution": "cancelled",
  "resolved_at": "2026-09-26T21:42:40+05:30",
  "resolution_method": "cancelword"
}

Output:
"At 9:42 PM, elevated vocal stress and 14 seconds of unexpected silence were
detected during your call. No code word was used. An alert was sent to Priya
and cancelled 40 seconds later using your cancel word."
```

> Write `summary_text` back to `alert_events` **via the backend API**, not directly from the agent process.

---

## 6. MCP Server Specification

### 6.1 Tool Surface (complete list with schemas)

```json
[
  {
    "name": "get_alert_history",
    "description": "Fetch the user's past distress alerts (read-only).",
    "input_schema": {
      "type": "object",
      "properties": {
        "limit": {"type": "integer", "default": 10},
        "since": {"type": "string", "description": "ISO 8601 date, optional"}
      }
    }
  },
  {
    "name": "get_current_status",
    "description": "Whether protection is currently active and the current sensitivity level.",
    "input_schema": {"type": "object", "properties": {}}
  },
  {
    "name": "list_trusted_contacts",
    "description": "List trusted contacts by name and role. Phone numbers omitted unless caller is authenticated as account owner.",
    "input_schema": {"type": "object", "properties": {}}
  },
  {
    "name": "add_trusted_contact",
    "description": "Add a trusted contact. Client should confirm with the user before calling.",
    "input_schema": {
      "type": "object",
      "properties": {
        "name": {"type": "string"},
        "phone": {"type": "string"},
        "role": {"type": "string"}
      },
      "required": ["name", "phone"]
    }
  },
  {
    "name": "set_codeword",
    "description": "Set the distress code word. Server re-runs collision checks against the existing cancel word.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_cancelword",
    "description": "Set the cancel word. Server re-runs collision checks against the existing code word.",
    "input_schema": {
      "type": "object",
      "properties": {"phrase": {"type": "string"}},
      "required": ["phrase"]
    }
  },
  {
    "name": "set_sensitivity",
    "description": "Set detection sensitivity level.",
    "input_schema": {
      "type": "object",
      "properties": {"level": {"type": "string", "enum": ["low", "medium", "high"]}},
      "required": ["level"]
    }
  },
  {
    "name": "trigger_test_alert",
    "description": "Send a clearly-labeled TEST message to a contact. Never sends a real unlabeled emergency alert — hard-coded server-side.",
    "input_schema": {
      "type": "object",
      "properties": {"contact_id": {"type": "string"}},
      "required": ["contact_id"]
    }
  },
  {
    "name": "explain_last_alert",
    "description": "Return the Incident Review Agent's plain-language summary for the most recent alert event.",
    "input_schema": {"type": "object", "properties": {}}
  }
]
```

**Permanently excluded (do not implement, even behind a flag):**
- Any `trigger_real_alert` style tool
- Raw audio / live microphone stream access
- Any tool that returns another user's data

### 6.2 Implementation Sketch

```python
# mcp_server/mcp_server.py
from mcp.server import Server
from mcp.server.stdio import stdio_server
from backend_client import BackendClient  # thin wrapper around the REST API

server = Server("silentsignal")
backend = BackendClient()  # authenticated per-connection via OAuth exchange

# Hard-coded here intentionally — cannot be overridden by any MCP client input.
TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."

@server.list_tools()
async def list_tools():
    return [...]  # tools from §6.1, verbatim

@server.call_tool()
async def call_tool(name: str, arguments: dict):
    if name == "get_alert_history":
        return await backend.get_alert_history(
            limit=arguments.get("limit", 10),
            since=arguments.get("since")
        )
    if name == "get_current_status":
        return await backend.get_current_status()
    if name == "list_trusted_contacts":
        return await backend.list_contacts(redact_phone=True)
    if name == "add_trusted_contact":
        return await backend.add_contact(**arguments)
    if name == "set_codeword":
        return await backend.set_codeword(arguments["phrase"])
    if name == "set_cancelword":
        return await backend.set_cancelword(arguments["phrase"])
    if name == "set_sensitivity":
        return await backend.set_sensitivity(arguments["level"])
    if name == "trigger_test_alert":
        msg = TEST_ALERT_TEMPLATE.format(user_name=await backend.get_user_name())
        return await backend.send_sms(arguments["contact_id"], msg, is_test=True)
    if name == "explain_last_alert":
        return await backend.get_last_alert_summary()
    raise ValueError(f"Unknown tool: {name}")

async def main():
    async with stdio_server() as (read, write):
        await server.run(read, write, server.create_initialization_options())
```

### 6.3 Auth
- Gate connection behind the same OAuth flow as the web dashboard.
- At connection time, exchange OAuth token for a scoped backend session — every tool call runs against that one user's data only.
- `list_trusted_contacts` redacts phone numbers unless verified as account owner (defense-in-depth).
- Write tools require a `confirm: true` flag in arguments, in addition to the MCP client's own confirmation UX.

---

## 7. Backend REST Endpoints

> Agents and MCP server both call into this same layer. Collision-check logic lives **once** in a shared backend function — the backend is the source of truth.

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/auth/signup` | Create user account |
| POST | `/api/auth/login` | Login, return token |
| GET | `/api/contacts` | List trusted contacts |
| POST | `/api/contacts` | Add contact |
| DELETE | `/api/contacts/{id}` | Remove contact |
| GET | `/api/config` | Get codeword/cancelword/sensitivity (masked) |
| PUT | `/api/config/codeword` | Set codeword (runs collision check) |
| PUT | `/api/config/cancelword` | Set cancelword (runs collision check) |
| PUT | `/api/config/sensitivity` | Set sensitivity |
| GET | `/api/alerts` | List alert history (paginated, since/limit) |
| GET | `/api/alerts/{id}` | Get one alert event, including summary_text |
| GET | `/api/alerts/latest/summary` | Convenience endpoint for `explain_last_alert` |
| POST | `/api/alerts/{id}/dispatch` | Internal: Contact Liaison Agent posts dispatch result |
| POST | `/api/alerts/{id}/resolve` | Internal: fusion engine posts resolution |
| POST | `/api/test-alert` | Sends hard-coded TEST template only |
| GET | `/api/status` | Current protection-active state + sensitivity |

---

## 8. Robustness Requirements

> Apply to **every module**, not just a subset.

| Requirement | Rule |
|-------------|------|
| **Idempotency** | Every write endpoint that could be retried (queue consumers especially) must be safe to process twice. Use unique constraint or idempotency key (e.g. `source_alert_event_id UNIQUE` in `admin_alert_records`). |
| **Timeouts on every external call** | Twilio, FCM, Anthropic API, and the queue all need explicit timeouts. Recommend 3–5s for anything on the alert-dispatch path. Never let a hung call block the cancel-window countdown. |
| **Circuit breaking on LLM path** | If the Liaison Agent's LLM call fails N times in a row (e.g. 3), skip it for a cooldown period and go straight to the fallback template. Don't let a degraded Anthropic API cause permanent delays. |
| **Retries with backoff** | For SMS/push notification delivery — but cap total retry time so a failing contact doesn't delay `escalate_to_next_contact`. |
| **Per-dependency health checks** | Postgres, Redis, queue, Twilio, and push provider each have their own health signal in M23. Not just one aggregate. |
| **Structured logging with correlation ID** | Thread `alert_event_id` through: fusion engine → dispatch → queue → admin consumer → routing → audit. Full incident path must be traceable across both backend services. |
| **Graceful degradation order** | (1) Fusion engine + SMS dispatch must work even if everything else is down; (2) queue publish can fail without blocking dispatch (log and retry async); (3) admin backend, MCP server, and all agents are allowed to degrade without affecting (1). |
| **Config validation at write time** | Use CHECK constraints in schema as second line of defense behind API validation. |

---

## 9. Safety Guardrail Checklist

> A checked box means a **passing test exists**, not just that it "seems right."

- [ ] Fusion engine's trigger decision has zero code path that calls any LLM before firing.
- [ ] Contact Liaison Agent's fallback template fires correctly when the LLM call is forcibly made to fail (test: kill the API key temporarily and confirm the SMS still goes out with the template).
- [ ] `trigger_test_alert` message is hard-coded server-side and cannot be overridden by MCP client input.
- [ ] Session Companion Agent's backend token has no write scope (test by attempting a write call with its token and confirming a 403).
- [ ] MCP server tool list contains no trigger/dispatch tool beyond `trigger_test_alert`.
- [ ] `list_trusted_contacts` via MCP omits phone numbers by default.
- [ ] Every write tool (agent or MCP) round-trips through the same backend validation as the web app — verified by confirming only one code path per write operation.
- [ ] Admin backend outage (simulate by stopping it) does not prevent a live alert from reaching trusted contacts.
- [ ] Queue message redelivery does not create duplicate admin alert records (idempotency test).
- [ ] Every mutating admin action produces exactly one audit row.

---

## 10. Environment Variables

```bash
# ── User Backend ──────────────────────────────────────────────────
ANTHROPIC_API_KEY=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=
USER_DATABASE_URL=           # Supabase Postgres connection string
USER_REDIS_URL=
FCM_SERVER_KEY=              # or ONESIGNAL_API_KEY
ALERT_QUEUE_URL=             # e.g. Redis Streams, RabbitMQ, or SQS connection string
MCP_OAUTH_CLIENT_ID=
MCP_OAUTH_CLIENT_SECRET=

# ── Admin Backend (separate service, separate secrets) ────────────
ADMIN_DATABASE_URL=
ADMIN_REDIS_URL=
ADMIN_JWT_SECRET=
EMERGENCY_SERVICES_WEBHOOK_URL=   # if escalation integration exists
```

---

## 11. File Structure

```
silentsignal/
├── user_backend/
│   ├── main.py
│   ├── routes/
│   │   ├── auth.py
│   │   ├── contacts.py
│   │   ├── config.py
│   │   ├── alerts.py
│   │   └── status.py
│   ├── services/
│   │   ├── collision_check.py       # shared codeword/cancelword collision logic (pure fn)
│   │   ├── fusion_engine.py         # detection engine (pure fn, deterministic, zero LLM)
│   │   ├── sms_dispatch.py          # Twilio wrapper + fallback template
│   │   ├── push_dispatch.py
│   │   └── alert_queue_producer.py
│   └── db/
│       └── schema.sql               # §3.1
│
├── admin_backend/
│   ├── main.py
│   ├── routes/
│   │   ├── auth.py
│   │   ├── alerts.py
│   │   ├── routing_rules.py
│   │   ├── analytics.py
│   │   ├── audit.py
│   │   └── health.py
│   ├── services/
│   │   ├── rbac.py
│   │   ├── routing_engine.py        # pure fn: route(alert, rules) -> action
│   │   ├── analytics_rollup.py      # scheduled job, writes analytics_daily_rollup
│   │   ├── audit_service.py         # shared record_audit() called from every write path
│   │   ├── alert_queue_consumer.py
│   │   └── monitoring.py
│   └── db/
│       └── admin_schema.sql         # §3.2
│
├── agents/
│   ├── shared_tool_loop.py          # run_agent(system_prompt, tools, dispatch_fn, msgs) -> str
│   ├── onboarding_agent.py          # §5.1
│   ├── companion_agent.py           # §5.2 — read-only token only
│   ├── liaison_agent.py             # §5.3 — fallback first, LLM second
│   └── review_agent.py              # §5.4 — single completion call
│
├── mcp_server/
│   └── mcp_server.py                # §6.2
│
├── fixtures/
│   ├── fusion_engine_cases.json     # M9 test fixtures (~10 cases)
│   └── routing_engine_cases.json    # M20 test fixtures
│
└── frontend/
    ├── mobile/
    ├── web-user/
    └── web-admin/
```

---

## 12. Demo Script

> Run through this at least **twice** before presenting.

1. **Onboarding Agent (live chat setup):** User says "my code word is 'is dinner ready', my cancel word is 'not right now'" (deliberately close). Agent flags the near-collision. User picks alternatives. Agent confirms and saves.

2. **Core detection:** Live code-word trigger → silent countdown → real SMS dispatch fires.

3. **Contact Liaison Agent:** Show the two differently-worded messages the primary vs. secondary contact received for the same event, side by side. *(Bonus: forcibly break the LLM call live to show the fallback SMS still fires.)*

4. **Incident Review Agent:** Open alert history, show the plain-language summary next to the raw confidence chart.

5. **Admin dashboard:** Show the same alert appearing on the admin side, get acknowledged by an operator, show the audit log entry it produced.

6. **MCP demo (closer):** Open Claude Desktop connected to the MCP server, live-type: "what was my last alert about?" then "add my roommate as a backup contact." Say explicitly: *"Claude can configure and inspect the system, but it has no tool that can fire a real alert — that authority stays with the deterministic on-device engine."*

---

## 13. Open Questions

> Resolve these before building the affected modules. Don't guess.

| # | Question | Affects | Recommendation |
|---|----------|---------|----------------|
| 1 | **Push provider:** FCM vs OneSignal? | `push_dispatch.py`, MCP `send_push` | Either works; decide early to finalize env vars |
| 2 | **Codeword storage:** plaintext vs hashed? | `safety_config` table, collision-check service | Plaintext for hackathon scope (hashing breaks phonetic similarity checks). Flag as hardening item for judges. |
| 3 | **MCP transport:** local stdio vs hosted remote server? | M16, demo setup | `stdio` is faster to demo without deployment risk. Remote SSE is stronger production story if time allows. |
| 4 | **Fusion engine location:** on-device (mobile) vs server-side? | M9 placement, M26 scope | **Critical — resolve before Phase C.** Affects network dependency for detection entirely. |
| 5 | **Message queue technology:** Redis Streams vs RabbitMQ vs SQS? | M11, M18 | Redis Streams is lowest-setup-cost given Redis is already in the stack. |
