SilentSignal — Full System Implementation Prompt for Claude Code
(Detection + Agentic Layer + MCP Server + User Backend + Admin Backend)
Purpose: Build-ready spec for Claude Code. Merges the agentic/MCP layer with the full user-side and admin-side architecture (Postgres, Redis, alert queue, routing engine, RBAC, audit, monitoring). Every module below is written to be buildable and testable in isolation, with explicit inputs/outputs, failure handling, and a definition of "done" — so no step depends on guessing what a neighboring module does.

0. How This Document Is Organized
§1 — full architecture (user side + admin side + infra), merged into one diagram.
§2 — module inventory: every buildable unit, its inputs, outputs, dependencies, and "done" criteria.
§3 — database schema (complete, both user and admin tables).
§4 — step-by-step build sequence, broken into small verifiable sub-steps per module.
§5 — agent specifications (unchanged core content from prior draft, kept for completeness).
§6 — MCP server specification.
§7 — robustness requirements that apply across every module (retries, idempotency, circuit breaking, health checks, observability).
§8 — safety guardrail checklist.
§9 — environment variables.
§10 — file structure.
§11 — demo script.
§12 — open questions.
Non-negotiables (unchanged, restate for Claude Code):
No LLM is ever the final authority on firing a real emergency alert — only the deterministic fusion engine.
Every write, from any agent, MCP tool, or admin action, passes through the same validated backend layer — never a parallel write path.
Any LLM call on the alert-dispatch path has a hard-coded non-LLM fallback, wired in from day one.
No tool anywhere can trigger a real (non-test) emergency dispatch except the fusion engine.
Every module listed in §2 must be independently testable — if a module can't be exercised without three other modules already running, split it further.

1. Merged Architecture
┌─────────────────────────── USER SIDE ───────────────────────────┐
│                                                                    │
│  📱 Mobile App                     💻 User Web App                │
│  - monitoring, voice input          - account, contacts            │
│  - stress/breathing/silence/        - codeword/cancelword config   │
│    codeword detection               - sensitivity config            │
│  - emergency trigger                - alert history                 │
│  - location capture                 - device management             │
│                                                                    │
└─────────────┬──────────────────────────────┬─────────────────────┘
              │                              │
              ▼                              ▼
     ┌─────────────────────────────────────────────────┐
     │              USER BACKEND (FastAPI/Node)          │
     │  - auth, profile mgmt, config mgmt                │
     │  - device sync, session mgmt                       │
     │  - alert history mgmt                              │
     │  - fusion & detection engine (deterministic)       │
     └───┬───────────────┬──────────────┬─────────────────┘
         │               │              │
         ▼               ▼              ▼
   ┌──────────┐   ┌────────────┐  ┌───────────────────┐
   │ Postgres  │   │  Redis     │  │ Notification Svc   │
   │ (profiles,│   │ (sessions, │  │ (push/SMS/call via │
   │ config,   │   │ detection  │  │  Twilio/FCM)        │
   │ contacts, │   │ state,     │  └─────────┬───────────┘
   │ alerts)   │   │ alert state)│            │
   └──────────┘   └────────────┘            ▼
                                     👤 Trusted Contact
         │
         │ alert event also published here ▼
         ▼
   ┌─────────────────────────────────────────────────────┐
   │                  ALERT QUEUE (message queue)          │
   └─────────────────────┬─────────────────────────────────┘
                          ▼
   ┌─────────────────────────────────────────────────────┐
   │             ADMIN BACKEND (separate service)           │
   │  - RBAC (super_admin / admin / operator)               │
   │  - Alert Management Service                             │
   │  - Routing Engine (assign / escalate / route by         │
   │    location or severity)                                │
   │  - Analytics Engine                                      │
   │  - Audit Service                                          │
   │  - System Monitoring Service                               │
   └───┬─────────────┬─────────────┬──────────────┬─────────┘
       ▼             ▼             ▼              ▼
  ┌─────────┐  ┌──────────┐  ┌────────────┐  ┌─────────────────┐
  │Postgres │  │  Redis   │  │ 🖥️ Admin   │  │ 🚨 Emergency     │
  │(admin   │  │(operator │  │  Web App    │  │  Services        │
  │accts,   │  │ sessions,│  │ (dashboard, │  │ (escalation      │
  │audit,   │  │ real-time│  │  alerts,    │  │  target when     │
  │routing  │  │ alert    │  │  routing,   │  │  routing rule    │
  │rules)   │  │ updates) │  │  analytics) │  │  fires)          │
  └─────────┘  └──────────┘  └────────────┘  └─────────────────┘

┌────────────────── AGENTIC + MCP LAYER (sits beside User Backend) ──────────────────┐
│  Onboarding Agent → writes via User Backend config endpoints                        │
│  Session Companion Agent → reads (read-only token) fusion engine state via Redis     │
│  Contact Liaison Agent → triggered by fusion engine event → calls Notification Svc    │
│  Incident Review Agent → reads resolved alert_events → writes summary_text            │
│  MCP Server → wraps the same User Backend REST endpoints, OAuth-gated                 │
└────────────────────────────────────────────────────────────────────────────────────┘

Key structural decision: the admin backend is a separate service from the user backend, talking only through the alert queue (one direction: user backend → queue → admin backend) and through its own Postgres/Redis instances. This means:
The admin side can go down without affecting live detection/alerting to trusted contacts (the user backend's own notification service path is independent of the admin backend).
The admin side is a monitoring/escalation/ops layer on top of the same alert events, not a dependency the detection path needs at trigger time.

2. Module Inventory
Each module = one buildable, independently testable unit. Build and test in this table's order within each phase; phases themselves follow §4.
#
Module
Depends on
Inputs
Outputs
"Done" means
M1
Postgres schema (user side)
none
schema.sql
tables created, migrations run
psql shows all tables; a seed script inserts one test user + contact without error
M2
Postgres schema (admin side)
none
admin_schema.sql
tables created
separate DB/schema namespace verified reachable independently of M1
M3
Redis setup (user side)
none
redis config
running instance, key namespace convention documented
can SET/GET a test key with TTL from a script
M4
Redis setup (admin side)
none
redis config
running instance
same as M3, separate instance/namespace
M5
User backend: auth
M1
signup/login requests
JWT/session token
a Postman/script test can sign up, log in, hit a protected route, get 401 without token
M6
User backend: config CRUD
M5
contact/codeword/sensitivity payloads
DB rows
each endpoint has a passing unit test incl. validation-failure cases
M7
Collision-check service
M6
codeword + cancelword strings
pass/fail + reason
unit tests cover: generic-word rejection, phonetic-collision rejection, valid-pair acceptance
M8
User backend: alert history CRUD
M1
alert event data
stored/retrieved alert rows
can create + fetch + paginate a fake alert via API
M9
Fusion & detection engine
M6, M8, M3
audio stream / mock signals
trigger/no-trigger decision + confidence breakdown
given a fixture set of mock signal inputs, produces the documented decision for each fixture (deterministic, no LLM call anywhere in this module)
M10
Notification service wrapper
M9 (event schema only)
contact + message + channel
delivery confirmation or error
can send a real test SMS via Twilio sandbox and a mocked push, independent of the fusion engine actually running
M11
Alert queue producer (user backend side)
M9
resolved/triggered alert event
message published to queue
a message appears in the queue when a test alert event is created, verified by a standalone consumer script
M12
Onboarding Agent
M6, M7
chat turns
tool calls → M6 endpoints
manual conversation test hits the collision-warning path and the successful-save path
M13
Contact Liaison Agent + fallback
M10
trigger event + contact list
sent messages, dispatch log rows
fallback path test passes with the LLM call forcibly disabled, before LLM path is even wired in
M14
Incident Review Agent
M8
resolved alert event data
summary_text string
given the example input in §5.4, produces a comparably-shaped 1-3 sentence summary
M15
Session Companion Agent
M9 (read path only)
status question
status answer
attempting a write call with this agent's token returns 403
M16
MCP server
M6, M8, M10 (test-alert only)
MCP tool calls
backend responses
tool list matches §6.1 exactly; trigger_test_alert cannot be made to send a non-test message under any input
M17
Admin backend: RBAC
M2
admin login
role-scoped token
operator token cannot hit super_admin-only route (403 test)
M18
Alert queue consumer (admin side)
M11, M2
queued alert message
stored admin-side alert record
a message published in M11's test also appears, transformed, in the admin DB
M19
Admin backend: Alert Management Service
M18
alert records
acknowledge/status-update actions
operator can acknowledge an alert and status persists
M20
Admin backend: Routing Engine
M18, M17
alert + routing rules
assignment to operator or escalation event
given a fixture rule set, correctly assigns/escalates for each fixture case
M21
Admin backend: Analytics Engine
M18
historical alert data
aggregate stats
one sample query (e.g. alerts per day) returns correct counts against seeded data
M22
Admin backend: Audit Service
M17, M19, M20
admin/operator actions
audit log rows
every write action in M19/M20 produces exactly one audit row
M23
Admin backend: System Monitoring Service
all backend services
health-check pings
health status per service
a deliberately-stopped dependency (e.g. kill Redis) shows as unhealthy within the configured check interval
M24
User Web App (frontend)
M5, M6, M8
user interactions
API calls to M5/M6/M8
can complete signup → add contact → set codeword → view empty alert history, end to end
M25
Admin Web App (frontend)
M17, M19, M20, M21
operator interactions
API calls to M17/M19/M20/M21
operator can log in, see a seeded alert, acknowledge it, see it reflected in analytics
M26
Mobile App
M5, M9
mic/sensor input
trigger events sent to backend
can run the base detection loop against mock audio fixtures and correctly call the backend on trigger

This table is the thing to keep open while building — each module's "done" criteria is a concrete test, not a vibe check.

3. Database Schema (complete)
3.1 User-side Postgres (owns: profiles, config, contacts, alerts, sessions)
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
    confidence_breakdown JSONB,
    location_lat DOUBLE PRECISION,
    location_lng DOUBLE PRECISION,
    is_test BOOLEAN DEFAULT false,
    summary_text TEXT,
    queue_published_at TIMESTAMPTZ -- set when M11 successfully publishes to the queue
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

3.2 Admin-side Postgres (separate DB or at minimum separate schema — owns: admin accounts, roles, routing rules, audit, analytics rollups)
-- Admin/operator accounts
CREATE TABLE admin_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT CHECK (role IN ('super_admin','admin','operator')) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- Mirrored alert records (populated by the queue consumer, M18 — NOT a foreign key
-- into the user DB, since these are separate databases/services)
CREATE TABLE admin_alert_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_alert_event_id UUID NOT NULL, -- matches alert_events.id from user DB, no FK constraint across DBs
    user_id UUID NOT NULL, -- opaque reference, no FK across DBs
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
    rule_type TEXT CHECK (rule_type IN ('assign_available_operator','escalate_unacknowledged','route_by_location','route_by_severity')) NOT NULL,
    config JSONB NOT NULL, -- e.g. {"timeout_seconds": 120} for escalate_unacknowledged
    priority INT DEFAULT 0,
    active BOOLEAN DEFAULT true
);

-- Audit log
CREATE TABLE audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID NOT NULL REFERENCES admin_accounts(id),
    action TEXT NOT NULL, -- e.g. 'acknowledge_alert', 'update_routing_rule'
    target_type TEXT NOT NULL, -- e.g. 'admin_alert_records'
    target_id UUID,
    details JSONB,
    occurred_at TIMESTAMPTZ DEFAULT now()
);

-- Precomputed analytics rollups (refreshed periodically, not computed live on every dashboard load)
CREATE TABLE analytics_daily_rollup (
    day DATE PRIMARY KEY,
    total_alerts INT,
    alerts_cancelled INT,
    alerts_confirmed INT,
    alerts_escalated INT,
    avg_resolution_seconds NUMERIC
);

Why separate databases, not just separate schemas: it lets the admin backend's own outage/maintenance never touch the user backend's write path, and it makes the "admin side can go down without affecting live protection" property enforceable rather than just documented. If time is short, a separate schema in the same Postgres instance is an acceptable fallback — but keep the two backend services separate regardless.

4. Step-by-Step Build Sequence
Each phase below lists sub-steps, not just a module name — build and verify each sub-step before moving to the next. This is the sequence to hand to Claude Code directly, one phase (or even one sub-step) per work session.
Phase A — Foundations (M1–M4)
Write backend/db/schema.sql (user side, §3.1). Run it against a local/dev Postgres.
Write a seed script: insert one test user, one test contact, one safety_config row. Run it, confirm via SELECT.
Write admin_backend/db/admin_schema.sql (§3.2) against a separate Postgres instance/connection string.
Seed one super_admin, one admin, one operator account (hash passwords properly — don't store plaintext even in seed data).
Stand up Redis for the user backend; write a 5-line smoke-test script: SET key value EX 30, GET key, confirm expiry works.
Stand up a second Redis instance (or logically separated DB index) for the admin backend; repeat the smoke test.
Checkpoint: all four data stores are reachable independently, with no application code yet. Do not proceed until this checkpoint passes.
Phase B — User Backend Core (M5–M8)
Implement POST /api/auth/signup, POST /api/auth/login. Write tests: valid signup, duplicate email rejected, login returns valid token, wrong password rejected.
Implement an auth middleware that rejects requests without a valid token (test: hit a protected route with no token → 401; with a garbage token → 401).
Implement GET/POST /api/contacts, DELETE /api/contacts/{id}. Test: add, list, delete, and confirm ownership scoping (user A cannot delete user B's contact — write this test explicitly, it's a common real bug).
Implement backend/services/collision_check.py as a pure function (no DB, no network) — check_collision(codeword, cancelword) -> (bool, reason). Write unit tests first: exact match, near-phonetic match (e.g. use a simple string-distance or phonetic-encoding library — Soundex/Metaphone are fine for a hackathon), generic-word list rejection, valid distinct pair passes.
Wire the collision-check function into PUT /api/config/codeword and /cancelword. Test: attempting to set a colliding pair returns a 4xx with the reason string, not a silent failure.
Implement PUT /api/config/sensitivity.
Implement POST/GET /api/alerts, GET /api/alerts/{id}, pagination on GET /api/alerts?since=&limit=. Test with fixture alert rows.
Checkpoint: run the full auth → contacts → config → alerts flow via a script or Postman collection, end to end, with no manual DB edits required.
Phase C — Detection + Dispatch Path (M9–M11)
Implement the fusion engine as a pure function taking a structured signal input ({stress_score, breathing_score, silence_seconds, codeword_detected}) and the user's sensitivity_level, returning {trigger: bool, confidence_breakdown: {...}}. No I/O inside this function — I/O (reading sensitivity, writing the alert row) happens in the calling layer.
Write a fixture file of ~10 input/expected-output pairs covering: clear trigger, clear non-trigger, borderline case at each sensitivity level, codeword-forces-trigger regardless of other scores. Run the pure function against every fixture — 100% must match before moving on.
Wire the calling layer: on trigger=true, write an alert_events row, start the cancel-window countdown (per base plan timing), and only after the countdown expires without a cancel-word, proceed to dispatch.
Implement notification_service wrapper: send_sms(to, message), send_push(device_token, payload), each returning a normalized {status, provider_id, error} shape regardless of which provider is behind it.
Test send_sms against Twilio's sandbox/test credentials — confirm a real message arrives on a test phone.
Implement the alert-queue producer: after an alert event resolves (any resolution type) OR at trigger time (decide which — recommend: publish at trigger time, so the admin side can potentially assist even before resolution), publish a message with {alert_event_id, user_id, triggered_at, confidence_breakdown, location}.
Write a standalone consumer script (throwaway, not part of the app) that just prints queue messages, to verify M11 in isolation before the admin backend exists to consume it for real.
Checkpoint: trigger a fixture "alert" end to end — fusion engine decides trigger → row written → countdown → (let it expire, no cancel) → SMS actually sent → queue message observed by the throwaway consumer.
Phase D — Agents (M12–M15)
Build agents/shared_tool_loop.py: a generic function run_agent(system_prompt, tools, tool_dispatch_fn, messages) -> str, wrapping the Anthropic tool-use loop (call model → if tool_use blocks, call tool_dispatch_fn, append tool_result, call model again → repeat until plain text response).
Build the Onboarding Agent using the shared loop + tools from §5.1. Manually run: (a) user picks a fine codeword/cancelword pair → confirms saved; (b) user picks a colliding pair → agent warns and asks again, using the actual collision_check service via the tool dispatch, not a re-implemented check in the prompt.
Build the SMS fallback template as a standalone function render_fallback(user_name, timestamp, location_link) -> str, with a unit test confirming all three fields appear in the output.
Build the Liaison Agent's dispatch path so that it calls the fallback function first, synchronously, before attempting the LLM call — i.e., have a fallback message ready in hand, then try to replace it with the LLM-composed one if that call succeeds within a strict timeout (e.g. 3s) and passes a validator (checks the hard-required fields are still present). If either condition fails, send the fallback that was already prepared.
Test: forcibly break the LLM call (bad API key) and confirm the fallback SMS still sends and used_fallback_template=true is recorded.
Test the happy path: real LLM call succeeds, produces a role-tailored message, hard-required fields still present, used_fallback_template=false.
Build the Incident Review Agent as a single completion call (no tool loop) over a resolved alert event's data. Test against the example in §5.4.
Build the Session Companion Agent with a backend token that is provisioned with read-only scope at the database/API-key level (not just informally) — test by attempting a write call with this token and confirming the backend itself rejects it (403), independent of what the agent's system prompt says.
Checkpoint: each of the four agents can be exercised independently via a script, without the other three running.
Phase E — MCP Server (M16)
Scaffold mcp_server/mcp_server.py per §6.2, listing all tools from §6.1 with the exact schemas — no more, no less.
Implement each tool by calling the already-built, already-tested User Backend REST endpoints from Phase B/C — do not write new business logic in the MCP layer.
Hard-code the trigger_test_alert message template directly in the MCP server code (not passed through from arguments) — write a test that attempts to pass a custom message argument to this tool and confirms it's ignored/rejected.
Test locally with a stdio transport and Claude Desktop's MCP config pointed at the running server, before adding OAuth.
Add OAuth gating: exchange token at connection time, scope every subsequent call to that user's ID. Test: two different OAuth-authenticated sessions cannot see each other's get_alert_history results.
Checkpoint: in Claude Desktop, "what was my last alert about?" and "add my roommate as a backup contact" both work end to end against the real backend.
Phase F — Admin Backend (M17–M23)
Implement admin auth + RBAC middleware (super_admin / admin / operator). Test: operator token hits a super_admin-only route → 403.
Implement the alert-queue consumer: subscribe to the queue from Phase C step 6, write each message into admin_alert_records. Test: publish a fixture message on the user-backend side, confirm it appears (transformed per §3.2 schema) on the admin side within a few seconds.
Implement the Alert Management Service: PATCH /admin/alerts/{id}/acknowledge, PATCH /admin/alerts/{id}/status. Test: status transitions persist and are only allowed by roles that should be allowed to make them (e.g. operator can acknowledge, only admin+ can close).
Implement the Routing Engine as a pure function route(alert_record, routing_rules) -> action where action is one of {assign(operator_id), escalate(), no_action}. Write a fixture set of rule configs + alert records + expected actions, test against all of them before wiring into the live consumer loop.
Wire the Routing Engine into the consumer: after M23-step-2 writes a record, immediately run routing and apply the resulting action (assign in DB, or call the escalation notifier).
Implement the Analytics Engine as a scheduled rollup job (analytics_daily_rollup table) rather than a live-computed query on every dashboard load — test: seed a day's worth of fixture alerts, run the rollup job, confirm the row matches expected aggregates.
Implement the Audit Service as a single shared function record_audit(actor_id, action, target_type, target_id, details) called from every write path in M19/M20 — never let a write happen without an accompanying audit call. Test: every mutating admin endpoint produces exactly one audit row per call.
Implement the System Monitoring Service: a health-check endpoint per dependency (/health/postgres, /health/redis, /health/queue) plus one aggregate /health endpoint. Test: stop Redis, confirm /health/redis flips to unhealthy within the configured poll interval, and the aggregate reflects it.
Checkpoint: a fixture alert published on the user-backend side flows all the way to: admin DB record created → routed/assigned per rules → visible via API → acknowledgeable → produces an audit row → reflected next time the analytics rollup runs.
Phase G — Frontends (M24–M26)
User Web App: build against the already-tested Phase B/C endpoints only. Sequence: signup/login screen → contacts management → codeword/cancelword setup (surface collision-check errors from the API, don't re-implement the check client-side) → sensitivity setting → alert history list + detail view.
Admin Web App: build against Phase F endpoints only. Sequence: operator login → dashboard (active alerts) → alert detail + acknowledge action → routing rules view (read-only is fine for hackathon scope, editable if time allows) → analytics view reading the rollup table → audit log viewer.
Mobile App: build against Phase B/C endpoints + the on-device fusion engine (M9's pure function, ported to mobile or called via a lightweight local API if running detection on-device isn't feasible in the time available — flag this as an open question, see §12). Sequence: onboarding flow (can call the Onboarding Agent via chat, or a plain form as a fallback if the agent isn't ready yet) → protected-session screen showing Session Companion Agent status → background detection loop → trigger/cancel/confirm UI → emergency dispatch (already tested in Phase C, mobile app just needs to call the same trigger path).
Checkpoint: a person with no prior knowledge of the codebase can go signup → configure → simulate a trigger → see the SMS arrive → see it in the admin dashboard → see it summarized in alert history, using only the built UIs, no direct API calls.

5. Agent Specifications
(Content unchanged from the prior draft — included here for completeness so this is a single self-contained document.)
5.1 Onboarding Agent — Tools
[
  {"name": "add_contact", "description": "Add a trusted contact to the user's account.",
   "input_schema": {"type": "object", "properties": {
      "name": {"type": "string"}, "phone": {"type": "string"},
      "role": {"type": "string", "enum": ["primary","secondary","workplace","other"]}},
      "required": ["name","phone"]}},
  {"name": "set_codeword", "description": "Set the user's distress code word after collision checks have passed.",
   "input_schema": {"type": "object", "properties": {"phrase": {"type": "string"}}, "required": ["phrase"]}},
  {"name": "set_cancelword", "description": "Set the user's cancel word after collision checks have passed.",
   "input_schema": {"type": "object", "properties": {"phrase": {"type": "string"}}, "required": ["phrase"]}},
  {"name": "set_sensitivity", "description": "Set detection sensitivity level.",
   "input_schema": {"type": "object", "properties": {"level": {"type": "string", "enum": ["low","medium","high"]}}, "required": ["level"]}}
]

System prompt requirements: only change config via tools; run collision checks (generic-word + phonetic-similarity) before saving and surface issues conversationally with 2-3 alternatives; confirm every save in one short sentence; never imply ability to trigger/cancel/test alerts.
5.2 Session Companion Agent (read-only)
Tools: get_current_status() only. Token must be backend-scoped read-only (enforced server-side, not just by the prompt).
5.3 Contact Liaison Agent
Tools: send_sms, send_push, escalate_to_next_contact, log_contact_reply (schemas as in prior draft, §4.3 there). Hard requirement: fallback template prepared and ready before attempting the LLM call; LLM output must pass a field-presence validator before replacing the fallback.
Fallback template:
"SilentSignal Alert: {user_name} may need help. Detected at {timestamp}.
Location: {location_link}. This is an automated safety alert."

5.4 Incident Review Agent
No tools — single completion call. Example:
Input: {"triggered_at":"2026-09-26T21:42:00+05:30","confidence_breakdown":{"stress":0.82,"breathing":0.6,"silence_seconds":14,"codeword_used":false},"resolution":"cancelled","resolved_at":"2026-09-26T21:42:40+05:30","resolution_method":"cancelword"}

Output: "At 9:42 PM, elevated vocal stress and 14 seconds of unexpected silence were detected during your call. No code word was used. An alert was sent to Priya and cancelled 40 seconds later using your cancel word."


6. MCP Server Specification
6.1 Tool Surface
[
  {"name": "get_alert_history", "input_schema": {"type":"object","properties":{"limit":{"type":"integer","default":10},"since":{"type":"string"}}}},
  {"name": "get_current_status", "input_schema": {"type":"object","properties":{}}},
  {"name": "list_trusted_contacts", "input_schema": {"type":"object","properties":{}}},
  {"name": "add_trusted_contact", "input_schema": {"type":"object","properties":{"name":{"type":"string"},"phone":{"type":"string"},"role":{"type":"string"}},"required":["name","phone"]}},
  {"name": "set_codeword", "input_schema": {"type":"object","properties":{"phrase":{"type":"string"}},"required":["phrase"]}},
  {"name": "set_cancelword", "input_schema": {"type":"object","properties":{"phrase":{"type":"string"}},"required":["phrase"]}},
  {"name": "set_sensitivity", "input_schema": {"type":"object","properties":{"level":{"type":"string","enum":["low","medium","high"]}},"required":["level"]}},
  {"name": "trigger_test_alert", "input_schema": {"type":"object","properties":{"contact_id":{"type":"string"}},"required":["contact_id"]}},
  {"name": "explain_last_alert", "input_schema": {"type":"object","properties":{}}}
]

Explicitly excluded, permanently: any real-trigger tool, raw audio/mic access, any cross-user data access.
6.2 Implementation Sketch
# mcp_server/mcp_server.py
from mcp.server import Server
from mcp.server.stdio import stdio_server
from backend_client import BackendClient

server = Server("silentsignal")
backend = BackendClient()  # authenticated per-connection via OAuth exchange

TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."

@server.list_tools()
async def list_tools():
    return [...]  # exactly §6.1

@server.call_tool()
async def call_tool(name: str, arguments: dict):
    if name == "get_alert_history":
        return await backend.get_alert_history(limit=arguments.get("limit", 10), since=arguments.get("since"))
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


7. Robustness Requirements (apply to every module, not just a subset)
Idempotency: every write endpoint that could plausibly be retried (queue consumers especially) must be safe to process twice — use a unique constraint or an idempotency key (e.g. source_alert_event_id unique in admin_alert_records) so a redelivered queue message doesn't create a duplicate.
Timeouts on every external call: Twilio, FCM, Anthropic API, and the queue itself all need explicit timeouts (recommend 3-5s for anything on the alert-dispatch path) — never let a hung external call block the cancel-window countdown or the dispatch path.
Circuit breaking on the LLM path specifically: if the Liaison Agent's LLM call fails N times in a row (e.g. 3), skip attempting it for a cooldown period and go straight to the fallback template — don't let a degraded Anthropic API turn every alert into a 3-second delay forever.
Retries with backoff for notification delivery (SMS/push) — but cap total retry time so a failing contact doesn't delay escalate_to_next_contact.
Health checks per dependency, not just one aggregate — Postgres, Redis, the queue, and each external API (Twilio, push provider) should each have their own health signal, surfaced in the System Monitoring Service (M23).
Structured logging with a correlation ID (recommend alert_event_id) threaded through fusion engine → dispatch → queue → admin consumer → routing → audit, so a single incident's full path is traceable in logs even across the two separate backend services.
Graceful degradation order, most to least critical: (1) fusion engine + SMS dispatch must keep working even if everything else is down; (2) queue publish can fail without blocking dispatch (log and retry async, don't make it synchronous with the SMS send); (3) admin backend, MCP server, and all four agents are allowed to degrade or be unavailable without affecting (1).
Config validation at write time, not just read time — e.g. don't let sensitivity_level be written as anything outside the enum even via a direct DB script; keep the CHECK constraints in schema as a second line of defense behind API validation.

8. Safety Guardrail Checklist
[ ] Fusion engine's trigger decision has zero code path calling any LLM before firing.
[ ] Liaison Agent's fallback fires correctly with the LLM call forcibly disabled (test explicitly).
[ ] trigger_test_alert message is hard-coded server-side; a custom message argument is ignored/rejected.
[ ] Session Companion Agent's token is rejected by the backend on any write attempt (403), independent of prompt wording.
[ ] MCP tool list contains no trigger/dispatch tool beyond trigger_test_alert.
[ ] list_trusted_contacts via MCP omits phone numbers by default.
[ ] Every write tool (agent, MCP, or admin) round-trips through the same backend validation as the corresponding web/mobile UI action — no parallel "agent version" of any write.
[ ] Admin backend outage (simulate by stopping it) does not prevent a live alert from reaching trusted contacts.
[ ] Queue message redelivery does not create duplicate admin alert records (idempotency test).
[ ] Every mutating admin action produces exactly one audit row.

9. Environment Variables
# User backend
ANTHROPIC_API_KEY=
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM_NUMBER=
USER_DATABASE_URL=
USER_REDIS_URL=
FCM_SERVER_KEY=            # or ONESIGNAL_API_KEY
ALERT_QUEUE_URL=           # e.g. Redis Streams, RabbitMQ, or SQS connection string
MCP_OAUTH_CLIENT_ID=
MCP_OAUTH_CLIENT_SECRET=

# Admin backend (separate service, separate secrets where possible)
ADMIN_DATABASE_URL=
ADMIN_REDIS_URL=
ADMIN_JWT_SECRET=
EMERGENCY_SERVICES_WEBHOOK_URL=   # if escalation integration exists


10. File Structure
silentsignal/
├── user_backend/
│   ├── main.py
│   ├── routes/ (auth.py, contacts.py, config.py, alerts.py, status.py)
│   ├── services/ (collision_check.py, sms_dispatch.py, push_dispatch.py,
│   │              fusion_engine.py, alert_queue_producer.py)
│   └── db/schema.sql
├── admin_backend/
│   ├── main.py
│   ├── routes/ (auth.py, alerts.py, routing_rules.py, analytics.py, audit.py, health.py)
│   ├── services/ (rbac.py, routing_engine.py, analytics_rollup.py, audit_service.py,
│   │              alert_queue_consumer.py, monitoring.py)
│   └── db/admin_schema.sql
├── agents/
│   ├── shared_tool_loop.py
│   ├── onboarding_agent.py
│   ├── companion_agent.py
│   ├── liaison_agent.py
│   └── review_agent.py
├── mcp_server/
│   └── mcp_server.py
├── fixtures/
│   ├── fusion_engine_cases.json      # M9 test fixtures
│   └── routing_engine_cases.json     # M20 test fixtures
└── frontend/
    ├── mobile/
    ├── web-user/
    └── web-admin/


11. Demo Script
Onboarding Agent — live setup, deliberately-close codeword/cancelword, show the collision warning, then successful save.
Core detection — live code-word trigger → countdown → real SMS.
Contact Liaison Agent — show tailored primary vs. secondary messages, and (bonus) forcibly break the LLM call live to show the fallback SMS still fires.
Incident Review Agent — alert history plain-language summary next to raw confidence chart.
Admin dashboard — show the same alert appearing on the admin side, get acknowledged by an operator, show the audit log entry it produced.
MCP demo (closer) — Claude Desktop: "what was my last alert about?" / "add my roommate as a backup contact," with the explicit safety line about no real-trigger tool existing.

12. Open Questions
Push provider: FCM vs OneSignal.
Plaintext vs hashed codeword/cancelword storage (recommend plaintext for hackathon scope; flag as hardening item).
MCP transport: local stdio (fast to demo) vs. hosted remote server (stronger production story, more deployment risk before the deadline).
New, from this expansion: where does the fusion engine actually run — on-device (mobile app, no network dependency for detection itself) or server-side (simpler to build once, but makes detection dependent on network connectivity)? This decision affects M9's placement and M26's scope significantly — resolve before Phase C.
New: message queue technology choice (Redis Streams reusing the existing Redis instance vs. a dedicated broker like RabbitMQ/SQS) — Redis Streams is the lowest-setup-cost option given Redis is already in the stack.

