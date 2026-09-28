# SilentSignal — Build Progress Tracker
> **Live document.** All agents append to this file after completing any phase or checkpoint. Never delete existing entries.  
> Last updated: 2026-09-27 (Gemini calls trimmed, Liaison on a fast model, real-SMS check ready)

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
| A | Foundations | M1–M4 | ✅ DONE | AGENT-FOUNDATIONS |
| B | User Backend Core | M5–M8 | ✅ DONE | AGENT-USER-BACKEND |
| C | Detection + Dispatch | M9–M11 | 🔄 IN PROGRESS (all module files present — checkpoint pending) | AGENT-DETECTION |
| D | AI Agents | M12–M14 | ✅ DONE | AGENT-AI-LAYER |
| E | MCP Server | M16 | 🔄 IN PROGRESS (all module files present — checkpoint pending) | AGENT-MCP |
| F | Admin Backend | M17–M23 | ✅ DONE | AGENT-ADMIN-BACKEND |
| G | Frontends | M24–M26 | 🔄 IN PROGRESS (all module files present — checkpoint pending) | AGENT-FRONTEND |

---

## Phase A — Foundations (M1–M4)

**Status:** ✅ DONE
**Agent:** AGENT-FOUNDATIONS

### Sub-steps
- [x] A.1 — Write `user_backend/db/schema.sql` and run against dev Postgres (M1)
- [x] A.2 — Run seed script: insert test user, test contact, safety_config row; verify via SELECT (M1)
- [x] A.3 — Write `admin_backend/db/admin_schema.sql` and run against separate Postgres (M2)
- [x] A.4 — Seed super_admin, admin, operator accounts with hashed passwords (M2)
- [x] A.5 — Stand up Redis (user backend); smoke-test SET/GET/TTL (M3)
- [x] A.6 — Stand up Redis (admin backend, separate namespace); same smoke-test (M4)

### Checkpoint
> All four data stores reachable independently, no application code yet.

**Result:** ✅ PASS (2026-09-26) — `scripts/verify_stores.py`: 12/12 checks (both Postgres reachable with all tables and no cross-side tables; both Redis SET/GET EX 30 + expiry; instances separate).  
**Notes:** Stores run via `docker-compose.yml` (pg-user :5442, pg-admin :5443, redis-user :6389 — also hosts the alert queue stream, redis-admin :6390). Seeds: `python -m user_backend.db.seed`, `python -m admin_backend.db.seed` (idempotent; admin passwords bcrypt). Schema deviations from §3.1/§3.2 are listed at the top of each schema file: `trusted_contacts` role CHECK + UNIQUE(user_id, phone); `alert_events.resolution_method`; `alert_dispatches.contact_id` nullable ON DELETE SET NULL; `sessions.scope` (read-only tokens at DB level — always `full` since the 2026-09-27 scope cut); `admin_alert_records.resolution/resolved_at/is_test` (needed by analytics rollup). Interfaces for parallel phases pinned in `CONTRACTS.md`.

---

## Phase B — User Backend Core (M5–M8)

**Status:** ✅ DONE
**Agent:** AGENT-USER-BACKEND  
**Depends on:** Phase A ✅

### Sub-steps
- [x] B.1 — Implement POST /api/auth/signup, POST /api/auth/login with tests (M5)
- [x] B.2 — Implement auth middleware; test no-token → 401, bad-token → 401 (M5)
- [x] B.3 — Implement GET/POST /api/contacts, DELETE /api/contacts/{id}; test ownership scoping (M6)
- [x] B.4 — Implement `collision_check(codeword, cancelword) -> (bool, reason)` as pure function with full unit tests (M7)
- [x] B.5 — Wire collision-check into PUT /api/config/codeword and /cancelword; test 4xx on collision (M7)
- [x] B.6 — Implement PUT /api/config/sensitivity (M6)
- [x] B.7 — Implement POST/GET /api/alerts, GET /api/alerts/{id}, pagination; test with fixture rows (M8)
- [x] B.8 — Recipient OTP verification for emergency contacts (`is_verified`, `POST /api/contacts/{id}/send-otp`, `POST /api/contacts/{id}/verify-otp`) with mobile UI inline verification flow.

### Checkpoint
> Full auth → contacts → config → alerts flow via script, no manual DB edits.

**Result:** ✅ PASS (2026-09-26) — `scripts/checkpoint_phase_b.py` 34/34 steps against a live server (re-run independently by orchestrator); `pytest tests/user_backend` 107 passed.  
**Notes:** Adds GAP-FILL endpoints from `CONTRACTS.md` (`/api/auth/readonly-token`, `/api/internal/*`). Collision check rejects the §12 demo pair ("ready" ≈ "right") and accepts distinct pairs; codeword/cancelword saves lock the config row so concurrent saves can't create a colliding pair. Read-scope tokens get 403 on any non-GET _(read-only token endpoint and check removed 2026-09-27 with the Session Companion; checkpoint is now 32 steps)_. All user-side SQL lives in `user_backend/repo.py`.

---

## Phase C — Detection + Dispatch (M9–M11)

**Status:** 🔄 IN PROGRESS (all module files present — checkpoint pending)
**Agent:** AGENT-DETECTION  
**Depends on:** Phase B ✅

### Sub-steps
- [x] C.1 — Implement `fuse(signals, sensitivity_level) -> {trigger, confidence_breakdown}` as pure function (M9)
- [x] C.2 — Write `fixtures/fusion_engine_cases.json` (≥10 cases); all fixtures pass (M9)
- [x] C.3 — Wire calling layer: trigger=true → write alert_events row → cancel-window countdown → dispatch (M9)
- [x] C.4 — Implement `send_sms`, `send_push` returning normalized `{status, provider_id, error}` (M10) _(send_push removed 2026-09-27 — user decision)_
- [ ] C.5 — Test send_sms against Twilio sandbox; confirm real SMS on test phone (M10)
- [x] C.6 — Implement alert-queue producer: publish `{alert_event_id, user_id, triggered_at, confidence_breakdown, location}` (M11)
- [x] C.7 — Write throwaway consumer script; verify queue message appears (M11)

### Checkpoint
> Fixture alert end-to-end: fusion trigger → row written → countdown → SMS sent → queue message observed.

**Result:** ⚠️ PASS except real SMS (2026-09-26) — `scripts/checkpoint_phase_c.py`: fusion trigger → alert row → cancel window → fallback dispatch row per contact → `triggered`/`resolved` queue messages observed → **server hard-killed mid-countdown, restarted, recovered alert still dispatched**. SMS ran **dry-run** (`delivery_status=unknown`) because no Twilio credentials exist, so "SMS actually sent" is unproven (see Blockers). `pytest tests/user_backend tests/detection` 285 passed / 1 skipped (live Twilio). Also re-run with both admin stores stopped: still PASS.  
**Notes:** Fusion (pure, AST-checked no I/O): codeword forces trigger; else ≥2 indicators (stress ≥0.6, breathing ≥0.6, silence ≥10s) AND weighted score ≥ threshold (low 0.75 / medium 0.6 / high 0.45); 17 fixtures. Server-side `audio_features` derives stress/breathing/trailing-silence from the phone's dB envelope (locked hybrid decision). Calling layer: Liaison attempted first under a 10s deadline, then **every contact still lacking a dispatch row gets the fallback template**; exactly-once dispatch via Redis claim; pending alerts re-armed on startup (`ALERT_RECOVERY_ON_STARTUP`). Queue publishing is off the dispatch path and ordered per alert. `confirmed` during the countdown dispatches immediately.

---

## Phase D — AI Agents (M12–M15)

**Status:** ✅ DONE
**Agent:** AGENT-AI-LAYER  
**Depends on:** Phase C ✅

### Sub-steps
- [x] D.1 — Build `agents/shared_tool_loop.py`: `run_agent(system_prompt, tools, tool_dispatch_fn, messages) -> str` (M12)
- [x] D.2 — Build Onboarding Agent; test: good pair saves, colliding pair warns using real collision_check service (M12)
- [x] D.3 — Build `render_fallback(user_name, timestamp, location_link) -> str` standalone function with unit test (M13)
- [x] D.4 — Build Liaison Agent: fallback-first → LLM-second with 3s timeout + field-presence validator (M13)
- [x] D.5 — Test Liaison Agent: forcibly break LLM call → fallback SMS sends, `used_fallback_template=true` logged (M13)
- [x] D.6 — Test Liaison Agent: happy path → LLM succeeds → role-tailored message → `used_fallback_template=false` (M13)
- [x] D.7 — Build Incident Review Agent as single completion call; test against §5.4 example in MASTER_PROMPT.md (M14)
- [x] D.8 — Build Session Companion Agent with backend-scoped read-only token; test: write call → 403 from backend (M15) _(removed 2026-09-27 — user decision: not demonstrable)_

### Checkpoint
> Each agent exercisable independently via a script, without the other three running.

**Result:** ⚠️ PASS without LLM (2026-09-26) — `pytest tests/agents` against a live backend: 59 passed, 11 skipped (all need `GEMINI_API_KEY`). Verified: tool loop; onboarding surfaces the real collision-check 400; Liaison fallback-first with forcibly broken LLM (raising client, real SDK 401, hung call cut at 3s, late output ignored) → `used_fallback_template=true` rows; Companion read-only token → 403 on writes; review summary written via internal API. Each agent has a standalone CLI. **Unverified until a key is set:** live onboarding conversations (D.2), Liaison LLM happy path (D.6), Incident Review output vs §5.4 (D.7).  
**Update (2026-09-27):** ✅ PASS with live Gemini (`pytest -m live`). Passed against the real API: tool-loop echo, Onboarding valid pair saves + colliding pair ("is dinner ready" / "not right now") warns, Incident Review summary (1–3 sentences) on `gemini-3.8-flash`; Liaison role-tailored happy path (`used_fallback_template=false`) on `gemini-3.5-flash-lite`. On `gemini-3.8-flash` the Liaison happy path has so far only met provider-side errors (free-tier 429 quota, 503 overload) — and each time the fallback template went out, as designed. Non-live: `pytest tests/agents -m "not live"` 53 passed against a live backend. Fixes from live runs: Gemini rejects request deadlines under 10s (HTTP timeout floored at 10s; the 3s cutoff stays in `run_liaison`); Review agent keeps a reference to its client. The Session Companion (D.8 / M15) was removed on 2026-09-27, so the phase now covers three agents. _Later on 2026-09-27:_ the Liaison makes a single call on its own fast model (`GEMINI_LIAISON_MODEL`, `gemini-3.5-flash-lite`, measured 1.6s) and produced LLM-written, role-tailored messages (`used_fallback_template=false`) in the full running system (`e2e_full_flow.py --with-llm`), so the `gemini-3.8-flash` caveat above no longer applies to it.  
**Notes:** Liaison: fallback rendered and held before any LLM call; LLM drafts validated for name/timestamp/location link; circuit breaker opens after 3 consecutive failures (60s cooldown, per process). Agents service (`agents/server.py`, :8002) exposes onboarding chat for the mobile app _(companion endpoint removed 2026-09-27)_. Agents reach the backend only over REST.

---

## Phase E — MCP Server (M16)

**Status:** 🔄 IN PROGRESS (all module files present — checkpoint pending)
**Agent:** AGENT-MCP  
**Depends on:** Phase D ✅

### Sub-steps
- [x] E.1 — Scaffold `mcp_server/mcp_server.py` with exactly §6.1 tool schemas (no more, no less)
- [x] E.2 — Implement each tool delegating to User Backend REST endpoints; no new business logic
- [x] E.3 — Hard-code trigger_test_alert template; test: custom message arg passed → rejected
- [ ] E.4 — Test locally with stdio transport + Claude Desktop MCP config
- [x] E.5 — Add OAuth gating; test: two OAuth sessions cannot see each other's alert history

### Checkpoint
> In Claude Desktop, "what was my last alert about?" and "add my roommate as a backup contact" both work end-to-end.

**Result:** ⚠️ PASS via real stdio MCP client (2026-09-26) — `pytest tests/mcp_server` 43 passed incl. live backend: "what was my last alert about?" (`explain_last_alert`) and "add my roommate as a backup contact" (`add_trusted_contact`) end-to-end through the real stdio process; two users' sessions isolated; `trigger_test_alert` body is exactly `{contact_id}`. The same check inside the Claude Desktop GUI (E.4) needs a human.  
**Notes:** Tool list verified identical to the §6.1 JSON parsed from MASTER_PROMPT.md. §6.3's `confirm: true` not added (would break the exact-§6.1 requirement). E.5 implemented as credential→scoped-session exchange at startup (OAuth isn't applicable to stdio; hosted OAuth is the later upgrade).

---

## Phase F — Admin Backend (M17–M23)

**Status:** ✅ DONE
**Agent:** AGENT-ADMIN-BACKEND  
**Depends on:** Phase C ✅ (queue must be running)

### Sub-steps
- [x] F.1 — Implement admin auth + RBAC middleware; test: operator token hits super_admin route → 403 (M17)
- [x] F.2 — Implement alert-queue consumer; test: fixture message appears in admin DB within seconds (M18)
- [x] F.3 — Implement Alert Management Service (acknowledge, status-update); test: status transitions + role gates (M19)
- [x] F.4 — Implement `route(alert_record, routing_rules) -> action` as pure function; write `fixtures/routing_engine_cases.json` (M20)
- [x] F.5 — Wire Routing Engine into consumer; test fixture cases (M20)
- [x] F.6 — Implement Analytics Engine as scheduled rollup job; test: seed data → rollup → verify row (M21)
- [x] F.7 — Implement `record_audit()` called from every write path; test: every mutating endpoint → one audit row (M22)
- [x] F.8 — Implement health endpoints per dependency; test: stop Redis → /health/redis flips unhealthy (M23)

### Checkpoint
> Fixture alert: user queue → admin DB → routed → acknowledged → audit row → analytics rollup.

**Result:** ✅ PASS (2026-09-26) — `scripts/checkpoint_phase_f.py` 9/9 (fixture message → admin record + XACK → redelivery no duplicate → auto-assigned → operator acknowledges via API → 3 audit rows → rollup reflects it); `pytest tests/admin_backend` 118 passed. Both re-run independently by orchestrator.  
**Notes:** Routing rules evaluate by ascending priority; config shapes documented in `routing_engine.py`. Escalation only changes status + audits — it never calls the emergency webhook (R4). Audit exactly-once test enumerates every mutating route from OpenAPI. F.8 automated test simulates the outage with a dead port; the real container-stop check is done in the final integration pass. `admin_alert_records` has no FK or import into the user side.

---

## Phase G — Frontends (M24–M26)

**Status:** 🔄 IN PROGRESS (all module files present — checkpoint pending)
**Agent:** AGENT-FRONTEND  
**Depends on:** Phases B ✅ C ✅ F ✅

### Current state (2026-09-28)

- Product focus is now the mobile-first emergency flow and dashboard re-layout.
- Web user navigation is being reshaped to Home → Alerts → Contacts → History, with Safe Places shown on the Home screen only.
- The mobile alarm flow remains backend-authoritative; background audio wake-up is only realistic on Android with a foreground-service configuration and the phone powered on.
- The repo is already consistent with the real platform constraints; the current work is product/UI polish, not fake background detection.

### Sub-steps
- [x] G.1 — User Web App: signup/login screen (M24)
- [x] G.2 — User Web App: contacts management (M24)
- [x] G.3 — User Web App: codeword/cancelword setup, surface API collision errors (M24)
- [x] G.4 — User Web App: sensitivity setting + alert history list + detail view (M24)
- [x] G.5 — Admin Web App: operator login + dashboard (active alerts) (M25)
- [x] G.6 — Admin Web App: alert detail + acknowledge action (M25)
- [x] G.7 — Admin Web App: analytics view + audit log viewer (M25)
- [x] G.8 — Mobile App: onboarding flow + protected-session screen (M26)
- [x] G.9 — Mobile App: background detection loop + trigger/cancel/confirm UI (M26)
- [x] G.10 — Mobile App: emergency dispatch (calls Phase C trigger path) (M26)

### Checkpoint
> No-codebase-knowledge person can: signup → configure → simulate trigger → see SMS → see in admin → see in history. UIs only.

**Result:** ⚠️ Automated equivalent PASS (2026-09-26) — web-user 29/29 and web-admin 34/34 scripted headless-Chrome checks against live backends; mobile web UI driven in headless Chrome plus `npm run smoke` 5/5 live scenarios and `npm test` 17/17; both web builds and mobile typecheck/web export clean. Cross-service `scripts/e2e_full_flow.py` PASS (signup → configure → trigger → dispatch → admin record → routed → acknowledged → audit → resolution → analytics → history). The checkpoint as written (a person with no codebase knowledge, UIs only, real SMS) still needs a human and Twilio credentials.  
**Notes:** Mobile runs detection during an in-app protected session (third-party apps cannot capture call audio); mock-fixture mode, native mic metering (expo-audio), and browser mic + Web Speech transcripts. _("Ask the companion" box removed 2026-09-27.)_ No client-side collision logic anywhere — API `detail` shown verbatim. Responsive desktop layout added across Expo web (localhost:8081): automatic two-column dashboard on desktop (>=1024px) with widescreen container, panoramic interactive map (460px), and inline emergency console; preserves phone-width stacked view on mobile viewports (<1024px).

---

## Blockers

> Any agent that cannot proceed appends here. Format: `[DATE] [AGENT] [MODULE] — description`.

- [2026-09-26] [AGENT-DETECTION] [M10] — Real SMS delivery unverified (C.5/TODO C.6, Phase C + G checkpoints): no Twilio credentials, so `send_sms` runs dry-run. Unblock: set `TWILIO_ACCOUNT_SID/AUTH_TOKEN/FROM_NUMBER`, then `TEST_SMS_TO=+1… pytest -m live` and `scripts/checkpoint_phase_c.py`. **Update 2026-09-27:** Twilio credentials are in `.env`; SMS stays dry-run until `SMS_DRY_RUN=false` and `TEST_SMS_TO=<your Twilio-verified number>` are set. The checkpoint now texts only `TEST_SMS_TO`, and every test/script number is in the fictional 555-0100..0199 range.
- [2026-09-26] [AGENT-AI-LAYER] [M12–M14] — Live LLM behaviour unverified (onboarding conversations, Liaison role-tailored messages, Incident Review vs §5.4): no `GEMINI_API_KEY`; 11 `@live` tests skip. Unblock: set the key, run `pytest -m live`, then the §12 demo script. **✅ RESOLVED 2026-09-27** — key set; every agent's live test has passed (see Phase D update). Free tier limits: 20 requests/day and 5/minute per model.
- [2026-09-26] [AGENT-MCP] [M16] — E.4 needs a human to connect Claude Desktop (`mcp_server/claude_desktop_config.example.json`) and try the two checkpoint phrases.
- [2026-09-26] [AGENT-FRONTEND] [M24–M26] — Phase G checkpoint needs a human walkthrough using only the UIs.

---

## Architectural Decisions (Locked)

| # | Area | Status | Decision |
|---|------|--------|----------|
| 1 | Push provider | ❎ REMOVED (2026-09-27) | Was FCM / Expo Push; no device registration existed, so alerts are SMS-only |
| 2 | Codeword storage | ✅ LOCKED | Plaintext (1-day hackathon velocity) |
| 3 | MCP transport | ✅ LOCKED | stdio (demo-ready) |
| 4 | Fusion engine & audio | ✅ LOCKED | **Hybrid**: Local on-device VAD & dB silence detection in RN Expo + server-side STT & multi-signal fusion in FastAPI |
| 5 | Message queue | ✅ LOCKED | Redis Streams (already provisioned) |
| 6 | LLM provider | ✅ LOCKED (2026-09-26, user decision) | **Google Gemini** via `google-genai` — `gemini-3.8-flash` for all agents; replaces the Anthropic API named in MASTER_PROMPT §5 / CLAUDE.md tech stack. System prompts, tool schemas, fallback-first Liaison and all guardrails unchanged. |
| 7 | Scope cut | ✅ LOCKED (2026-09-27, user decision) | Removed features that could not be demonstrated: push notifications, Liaison contact-reply follow-up (`escalate_to_next_contact` / `log_contact_reply`), Session Companion + read-only token endpoint, unused config (`MCP_OAUTH_*`, `EMERGENCY_SERVICES_WEBHOOK_URL`, `FCM_SERVER_KEY`, `GEMINI_COMPANION_MODEL`). MCP server kept. See `CONTRACTS.md` → Removed features. |
| 8 | Manual trigger | ✅ LOCKED (2026-09-27, user decision) | Mobile "Press & hold to notify circle" is a real trigger, routed **through the fusion engine**: `manual_trigger` signal on `/api/detection/evaluate` forces a trigger like the codeword (`reason: "manual"`), then the app confirms to dispatch immediately. R1/R4 still hold — `fuse()` is the only thing that fires. Admin severity treats it as high. |

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:35: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:38: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:40: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:41: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:44: Refreshed Phase Overview table

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 20:46: Refreshed Phase Overview table

---

## Safety Guardrail Checklist (MASTER_PROMPT §9) — evidence

| # | Guardrail | Evidence |
|---|---|---|
| 1 | Fusion trigger has no LLM code path | `tests/detection/test_fusion_engine.py` AST purity check (imports only `math`); trigger path in `alert_trigger.py` calls `fuse()` only |
| 2 | Liaison fallback fires when LLM forcibly fails | `tests/agents/test_liaison_agent.py` (raising client, Gemini bad-key `ClientError` via mocked transport, 403, 3s hang) + live-DB integration test; also observed live on 2026-09-27 when Gemini returned 503/429 — the template still went out |
| 3 | `trigger_test_alert` hard-coded, not overridable | `tests/mcp_server` (body is exactly `{contact_id}`) + backend 422 on extra `message` field (`tests/detection/test_dispatch_routes.py`) |
| 4 | ~~Companion token has no write scope~~ | N/A — Session Companion and read-only tokens removed 2026-09-27 (was: read-only token → 403 on writes) |
| 5 | MCP has no trigger/dispatch tool beyond test alert | `tests/mcp_server/test_mcp_tools.py` guardrail tests |
| 6 | `list_trusted_contacts` omits phones | MCP always sends `redact_phone=true`; live test confirms full number absent |
| 7 | One write path for agents/MCP/web | All user-side SQL in `user_backend/repo.py`; agents and MCP use REST only (no DB imports) |
| 8 | Admin outage doesn't stop live alerts | Phase C checkpoint re-run with admin Postgres + Redis containers stopped: PASS (2026-09-26) |
| 9 | Queue redelivery creates no duplicate | `tests/admin_backend/test_queue_consumer.py` + checkpoint F step 3 |
| 10 | Every mutating admin action → exactly one audit row | `tests/admin_backend/test_audit.py` (enumerates mutating routes from OpenAPI) |

Also verified: F.8 real outage — stopping the admin Redis container flips `/health/redis` to unhealthy within 6s and back on restart.

## Orchestration Log (2026-09-26)

- Built by an orchestrator plus parallel role agents (user-backend, detection, admin-backend, ai-layer, mcp, web frontend, mobile) against `CONTRACTS.md`; every agent's results were re-run independently before being recorded here.
- Full Python suite: `pytest -q` → 497 passed, 22 skipped (11 need an LLM key, 1 needs Twilio, 10 agent-integration tests need a backend on :8030 — they pass when one is running: 59 passed / 11 skipped).
- GAP-FILLs (spec had no entry point): `/api/detection/*`, `/api/alerts/{id}/resolve|dispatch`, `/api/test-alert` behaviour, `/api/auth/readonly-token`, `/api/internal/*`, agents service `:8002`, `GET /admin/operators`, server-side `audio_features`, startup recovery of pending alerts.
- Schema deviations are listed at the top of each schema file (see Phase A notes).
- Local-only: Docker Hub pulls fail on this machine's credential helper, so Redis runs from a locally built image via gitignored `docker-compose.override.yml`.

> 🤖 Auto-synced by sync_docs.py at 2026-09-26 23:15: Refreshed Phase Overview table

## Scope cut (2026-09-27)

- User decision: remove everything that can't be shown working. Removed push notifications, the Liaison's contact-reply follow-up tools, the Session Companion (and `/api/auth/readonly-token`, which only it used), and unused config. Safety-checklist item 4 (Companion token scope) no longer applies.
- Liaison now has the single `send_sms` tool; fallback-first, 3s deadline, validator, circuit breaker and one-dispatch-per-contact unchanged.
- Gemini fixes from live testing: request timeout floored at the API's 10s minimum (the Liaison's 3s cutoff is enforced in code); Review agent keeps a reference to its client. Live tests report Gemini 429/503 as skipped (provider-side), not failed.

> 🤖 Auto-synced by sync_docs.py at 2026-09-27 00:16: Refreshed Phase Overview table

## Status (2026-09-27)

| Check | Result |
|---|---|
| `pytest -m "not live"` (backend on :8030 for agent integration) | 495 passed, 0 failed _(486 before the call-reduction tests)_ |
| `pytest -m live` | 10 tests: 9 Gemini (pass when quota allows; 429/503 reported as skipped — Liaison happy path ✅ on its fast model), 1 Twilio (skipped until `SMS_DRY_RUN=false` + `TEST_SMS_TO`) |
| `scripts/checkpoint_phase_b.py` | 32/32 PASS |
| `scripts/checkpoint_phase_c.py` | PASS (SMS dry-run; restart recovery verified; real-SMS mode texts only `TEST_SMS_TO`) |
| `scripts/checkpoint_phase_f.py` | 9/9 PASS |
| `scripts/e2e_full_flow.py` | PASS (runs without Gemini by default). `--with-llm`: Liaison LLM messages ✅; Review summary hit the `gemini-3.8-flash` daily quota (429) |
| web-user / web-admin builds, mobile `tsc` + tests + web export | PASS (mobile 17/17) |

Still open: real SMS (set `SMS_DRY_RUN=false` + `TEST_SMS_TO`), Claude Desktop check (E.4), human UI walkthrough (G checkpoint), final clean demo run (DEMO.3). For demo day: enable Gemini billing or set `GEMINI_MODEL=gemini-3.5-flash-lite` (free tier: 20 requests/day, 5/minute per model).
Local run helper: `scripts/start_all.ps1` starts every service in its own window.

## Gemini call reduction + demo dry run (2026-09-27)

User decision: keep all three agents, remove only redundant/avoidable Gemini calls.

| Flow | Calls before | Calls after |
|---|---|---|
| Liaison, per alert | 2 (drafts + an unused reply turn) | **1** — single call with forced `send_sms` function calls, one per contact; 0 when circuit open / no key / nobody left to notify |
| Onboarding, message whose saves succeed | 2 | **1** — deterministic confirmation + "Still to set up: …" line; 2 only when a save is rejected and the model must explain |
| Incident Review, test alert | 1 | **0** |
| Detection, countdown, SMS | 0 | 0 |

- Liaison moved to its own fast model (`GEMINI_LIAISON_MODEL`, default `gemini-3.5-flash-lite`): measured **1.6s** for one call producing valid, role-tailored drafts for both contacts, inside the 3s deadline. `gemini-3.8-flash` never answered inside 3s in any run (quota 429 / overload 503), so every alert fell back to the template. It also moves Liaison calls onto a separate free-tier quota.
- Test phone numbers now use the fictional NANP range 555-0100..0199; `scripts/checkpoint_phase_c.py` texts only `TEST_SMS_TO` when real SMS is on; `scripts/e2e_full_flow.py` always runs SMS dry-run. No script can text a stranger.
- **Demo dry run (DEMO.1, API level):** step 1 collision warning ✅ (backend reason + live Onboarding warning); steps 2–5 via `e2e_full_flow.py --with-llm` ✅ trigger → silent countdown → **LLM-written, role-tailored messages (`used_fallback_template=false`)** → admin record, routing, acknowledge, audit → analytics; step 6 MCP ✅ (`tests/mcp_server` live, real stdio process). Failures noted: Review summary and Onboarding hit `gemini-3.8-flash` free-tier quota (429) / overload (503) — both passed live earlier; Liaison missed its deadline on `gemini-3.8-flash` — fixed (DEMO.2) with the fast model. For demo day: enable billing or set `GEMINI_MODEL=gemini-3.5-flash-lite`.
- Tests: `pytest -m "not live"` 495 passed (with a backend on :8030). Live: Liaison happy path ✅ on the fast model.

## Mobile Native Speech Recognition (2026-09-27)
- Integrated `expo-speech-recognition` with native plugins in `app.json` for Android and iOS.
- Configured continuous speech recognition with auto-restart and zero-lag streaming for 24/7 on-device distress codeword detection.
- Native speech transcripts and audio metering envelopes stream seamlessly to the deterministic fusion detection loop.
- Typecheck (`tsc --noEmit`) and mobile test suite (`17/17 tests`) passing cleanly.

## Web Apps: Vite → Next.js (2026-09-27)
- `frontend/web-user` and `frontend/web-admin` are now Next.js 16 (App Router); the Vite apps are removed. Same folders and ports (5173 / 5174), so `CORS_ORIGINS`, start scripts and VS Code tasks are unchanged.
- Env vars renamed: `VITE_API_URL` → `NEXT_PUBLIC_API_URL`, `VITE_ADMIN_API_URL` → `NEXT_PUBLIC_ADMIN_API_URL`.
- Admin pages ported (dashboard, alert detail, routing rules, analytics, audit, health). Both apps read the `localStorage` session after mount to avoid hydration errors.
- Verified: both `next build` clean; headless-Chrome checks against mocked backends — web-admin 18/18, web-user 10/10. Not yet re-run against live backends.


## Stealth redesign + Safe Havens plugin + manual trigger (2026-09-27)

User decisions: real manual trigger; Tailwind v4 + HeroUI v2 on both web apps, Uniwind + HeroUI Native on mobile ("if a library has issues, don't mock it — report it"); full admin 4C redesign; no biometrics (token stays in memory).

- **Design system (all three apps):** "Mellow Stealth" tokens — canvas `#F8FAFC`/`#0F172A`, surface `#FFFFFF`/`#1E293B`, teal accent `#0D7377`/`#14B8A6`, cobalt route `#2563EB`, slate anchor `#334155`, emerald live dot `#10B981`, sand scale for caution/invalid. No red/orange/amber/rose/pink anywhere (default Tailwind palettes removed; HeroUI danger/warning mapped to sand). DM Sans + DM Mono only.
- **Backend (manual trigger):** `fusion_engine.fuse` gains `manual_trigger` (forces trigger, `reason: "manual"`, indicator `manual`); `EvaluateIn.manual_trigger`; `routing_engine.severity` = high for manual; review agent sees the flag. Fixtures: 19 fusion cases (+2). Tests: `pytest -m "not live"` **503 passed, 0 failed** (with stores up and a backend on :8030), incl. new `test_manual_trigger_then_confirm_dispatches_immediately` / `..._requires_active_session`.
- **Safe Havens plugin** (`src/plugins/safe_havens/` in web-user and mobile, identical pure `types.ts`/`service.ts`/`config.ts`): zero-key sample provider (4 invented places, labelled "Sample places" in the UI), street-grid route with turn-by-turn steps, street vs straight-line distance, walking minutes; provider swap is one line in `config.ts`. Map = Leaflet + OpenStreetMap tiles (greyscale). Droppability verified: with the plugin folder and its documented mount points deleted, web-user `tsc` and mobile `tsc` + remaining 24 tests pass.
- **Mobile:** Uniwind 1.12 (free JS engine, not Uniwind Pro) + HeroUI Native 1.0.10. Intro → auth → Journey Hub (Guard chip, Safe Haven map + dropdown, Start/End walk, ambient dB wave, circle pills, hold-to-notify) + restyled Setup; haptics on every press. `npm run typecheck` clean, `npm test` 30/30, `expo export` web + android bundle, headless-Chrome run of the web export (mock API) incl. the hold flow sending `manual_trigger` then `confirmed`.
- **Web user:** Tailwind 4.3 + HeroUI 2.8.10. New dashboard `/` and `/safe-places`; alerts, alert detail, contacts (tier pills, delete via blur modal), settings (server errors verbatim in invalid inputs). `next build` clean; checked in headless Chrome against a live backend.
- **Web admin:** full 4C redesign — dependency command bar (Postgres/Redis/Queue/Twilio-configured), triage board (5 s poll, KPIs, sticky striped table, severity legend), incident detail (GPS in mono, sensor breakdown incl. manual hold, acknowledge/assign/status with backend role gates, audit trail), routing rules, analytics, audit, health. `next build` clean; read-only live check against the admin backend.
- **Not verified:** anything native on a real Android device (WebView map, haptics, HeroUI popovers, fonts); OSM tiles inside the Android WebView; admin write actions and operator-role view in the new UI; web dispatch-log/countdown states with real rows; the "Manual hold" rows in both web UIs with a real manual alert (covered by types/build only).
- **Known issues:** CARTO basemaps now require an API key (switched to OSM standard tiles — fine for demos, use a real tile provider or key for production); HeroUI Native `Select` doesn't open under react-native-web (web-only `Select.web.tsx` replacement); Safe Havens now uses a real OpenStreetMap provider (Overpass places + OSRM foot routing), but OSM/OSRM/tile hosts are unreachable from this cloud sandbox, and the public Overpass/OSRM/tile servers have usage limits unsuitable for production traffic — a self-hosted or paid OSM stack is needed before demo/production use.

## Mock purge, real telemetry HUD, Safe Havens on OpenStreetMap (2026-09-27)

- **Mock purge:** Removed `DeveloperPanel` and fixture-audio playback from mobile `SessionScreen` — the microphone is now the only signal source in the app; fixtures remain test-only inputs to the fusion engine's unit tests. Web export was re-checked to confirm it bundles zero fixture audio files.
- **Real-Time Acoustic Telemetry HUD + Security Phrase card** added to the mobile session screen, replacing the developer/mock surfaces removed above.
- **Safe Havens provider swap:** the sample/invented-places provider (SR.2/SR.9) is replaced by a real OpenStreetMap provider — Overpass API for places, OSRM `foot` profile for routing — on both mobile and web-user, sharing the same `types.ts`/`service.ts` contract. A labelled straight-line fallback is used only when OSRM routing is unavailable. Place availability is derived only from OSM tags (`opening_hours`/`amenity`/etc.) — no fabricated or assumed availability, and no fake origin coordinate is used.
- **Web-user hub:** the evaluation/simulation sandbox is replaced by a Live Acoustic Telemetry card; the manual SOS button no longer sends fabricated stress/breathing values — it sends the real `manual_trigger` signal only, same as mobile.
- **Verification:** mobile `npm test` 33/33; `npx tsc --noEmit` clean on both mobile and web-user; web-user `next build` OK; backend `pytest -q` 494 passed / 9 skipped; `scripts/e2e_full_flow.py` PASS (SMS dry-run, Liaison fallback template used); Playwright screenshots captured of both mobile-web and web-user frontends for visual confirmation.
- **Known limitation:** the Overpass and OSRM public endpoints are not reachable from this cloud sandbox's network, so the new OSM provider is exercised only via unit tests (`parseOverpassResponse`, `parseOsrmResponse`, fallback path) here — it still needs an on-device/real-network check before demo day.
- Also fixed in passing: web-user `/login` called `router.replace` during render when a session already existed (React "Cannot update a component while rendering a different component" warning) — moved into a `useEffect` keyed on `[session, mode, router]`; mobile `IntroScreen` illustration eyebrow renamed from "Sample route" to "Example walk" (it's an illustrative graphic, not live data).
- **Known issues:** CARTO basemaps now require an API key (switched to OSM standard tiles — fine for demos, use a real tile provider or key for production); HeroUI Native `Select` doesn't open under react-native-web (web-only `Select.web.tsx` replacement); no Google Places/Directions provider written (no key to test) — only the sample provider exists.

## DSP distress engine: calibration, ambient floor, YIN/pYIN, on-device Vosk (2026-09-28)

`fusion_engine.fuse` untouched (R1). All new parameters default to the old constants, so existing behaviour is unchanged without a calibration.

- **Calibration (backend):** new pure `services/calibration.py` → `compute_baseline(frames_db, f0)`. Thresholds are offsets from the clip's median level (voiced −9, breath −24..−9, level ramp −4..+16 dB), so a −26 dBFS talker gets exactly the old constants and a ±10 dB device gets identical features. Deviation from the spec: `voiced_db = mean + 4 dB` would read calm speech as silence. A silent clip (median < −55) falls back to the defaults. `POST /session/start` takes optional `{calibration_db, calibration_f0_hz}` → `ss:baseline:{user_id}` (EX 7200, per user — there is no session id), deleted on stop. The response adds `baseline` and plaintext `keywords` for on-device spotting.
- **Features:** `extract_features(..., baseline=None, ambient_floor_db=None, f0_hz=None)`. The ambient floor moves the breath band to floor+2..min(floor+12, voiced). With `f0_hz`, stress = 0.3 level + 0.2 variability + 0.2 spikes + 0.3 pitch jitter (vs the calibrated jitter baseline; full at +37 Hz). `extract_f0_pyin` (librosa) exists for offline analysis/tests only — the server never receives audio. `requirements.txt` + numpy, librosa.
- **Mobile loop:** sends `f0_hz` (lockstep with the envelope) and `ambient_floor_db` (10th percentile of each 10 s window, accepted only with no speech and σ < 2.5 dB). Uses the calibrated `voiced_db` for the silence run. Transcript from failed evaluates is carried to the next request. Offline code word (Levenshtein ≥ 0.85) → local 30 s countdown (`offline_trigger`); the cancel word or "I'm OK" drops the carried text. The server's fusion engine still decides once back online. Setup screen: 8 s "Calm voice" calibration (localStorage on web, memory-only on native).
- **Web mic:** the Web Speech API (which streams audio to Google) is replaced by Vosk-WASM (`vosk-browser` + `vosk-model-small-en-us-0.15`, `npm run fetch-model`, gitignored, cached in IndexedDB by vosk-browser), fed via AudioWorklet. There is no cloud STT fallback. Classic YIN pitch per 100 ms frame (0.8 ms/call; worst error 0.011% on the 120 Hz octave-trap vowel vs 113/500 wrong for naive autocorrelation).
- **Tests:** `pytest tests/detection` 174 → **232 passed**, 1 skipped (gain invariance ±10 dB, pYIN octave stability, ambient, pitch, routes). `tests/user_backend` 103 passed. Mobile `npm test` 30 → **55**; `tsc` clean. Headless Chrome with a speech WAV as fake mic: exact Vosk transcripts; transcription kept working with the model file gone from the server (IndexedDB).
- **Follow-up (2026-09-28): acceptance + tuning + native.**
  - **Browser acceptance ✅ 31/31** — `frontend/mobile/scripts/acceptance-web-offline.ts` (real Chrome over raw CDP, real app + backend, Windows TTS WAV as fake mic; prerequisites in its header). A: in 25 s of monitoring every body was JSON with the expected keys (18 KB up vs 800 KB as raw 16 kHz PCM), no audio, only remote host OSM tiles, Vosk transcripts arrived as text. B: Chrome offline + code word → local countdown in 1.2–3.3 s, "I'm OK" and no "Send now"; back online the carried transcript reached the fusion engine and the alert started 0.6–0.9 s later. C: offline code word, then cancel word → countdown gone, no alert after reconnect.
  - **Real-voice tuning** (9 voices: LibriSpeech, CMU Arctic, OSR; 5 M / 4 F; the real TS `yinPitch` at the web framing vs pYIN's Viterbi voicing). YIN defaults 0.15/0.20 → 0.20/0.20: same recall 0.67 and precision 0.99; gross errors 0.72 → 0.49 %, octave 0.56 → 0.36 %. At noise where 0.15 got 98/200 frames an octave low, 0.20 gets 0. Higher cutoffs raise recall (0.80 at 0.4) but let noisy frames (SNR ~3 dB) through with ~40 % wrong pitch, so they were rejected. Server jitter now uses a robust spread (`pitch_spread_hz`, 1.4826 × MAD): a plain std dev let a few outlier frames read 47 Hz where pYIN says 13. Default `jitter_baseline_hz` 8 → 25 Hz (calm spread 9–65 Hz, median 19). Calibration floor 5 → 10 Hz. An 8 s calibration clip's spread matches a 30 s window (ratio 0.89–1.11), so no correction was needed. Calm-speech stress with pitch went from 0.21–0.62 (one voice over the 0.6 indicator) to 0.13–0.55. `extract_f0_pyin` now uses pYIN's `voiced_flag`: the spec's `voiced_probs > 0.6` kept ~1 % of real male frames.
  - **Native:** calibration persisted with expo-file-system (sync `File` API, `calibrationStore.native.ts`). expo-speech-recognition is loaded with `requireOptionalNativeModule` (it is not in Expo Go, so the old static import would crash there; Expo Go now meters levels only). On-device recognition is used when supported (Android: once the en-US model is installed, whose download is requested otherwise), and the network recognizer is kept as a fallback so the code word keeps working. Native pitch: not built — expo-audio 57's `useAudioStream` exposes mic PCM in Expo Go, but sharing the mic with the speech recognizer needs testing on real phones.
  - **Web bundle:** `vosk-browser` is now loaded with dynamic `import()` and prewarmed when `useMicSource` mounts, so an offline start still works. Main web bundle 8.6 → 2.8 MB; Vosk is a separate 5.8 MB chunk.
  - Tests: `pytest tests/detection tests/user_backend` **337 passed**, 1 skipped; mobile `npm test` **56**; `tsc` clean.
  - Known: offline, the countdown card still says "Your circle will hear from you in 0:30" (they can't until back online). `npx expo lint` added eslint, eslint-config-expo, `eslint.config.js` and a `lint` script: kept for the user to decide.
- **Not done (by design):** Gemini "Tier 2" confirmation of borderline matches (would put an LLM in the trigger path — R1). The spec's fusion weights 0.40/0.35/0.25 differ from the locked engine's 0.4/0.3/0.3; the engine was kept.

## Beacon Link: Phases 0 to 2 (2026-09-28)

Spec: `docs/superpowers/specs/2026-09-28-beacon-link-design.md`. Plan: `docs/superpowers/plans/2026-09-28-beacon-link-plan-1-graph-crypto-backend.md`. Branch `feature/beacon-link`.

- **Phase 0, dependency graph:** `scripts/dep_graph.py` numbers every module (242 nodes) and writes `docs/dependency-graph.md`: node table, `u v TAG` edge list (659 edges, imports plus hand-kept contract edges from `docs/contract-edges.txt`), adjacency list, package adjacency matrix, Mermaid diagram. `--impact <id|path>` walks reversed edges (BFS) and lists dependents plus the tests to run.
- **Phase 1, packet and crypto:** `frontend/mobile/src/beacon/{packet,crypto}.ts` (verbatim copies in web-user, a test keeps them identical). 24-byte header plus a libsodium sealed box (X25519 + XSalsa20-Poly1305) holding JSON signed with the device's Ed25519 key. Pure JS (`tweetnacl`, `@noble/hashes`). `fixtures/beacon_vectors.json` (test keys only) is generated by TS and opened and verified by Python (`user_backend/services/beacon.py`, PyNaCl): the two sides are proven compatible.
- **Phase 2, backend:** tables `device_keys`, `beacon_deliveries`; endpoints `GET /api/beacon/public-key`, `POST /api/beacon/devices`, `POST /api/beacon/relay`, `GET /api/alerts/{id}/beacon` (CONTRACTS §2.4). Pure `check_beacon_packet` decides accept or reject; an accepted SOS goes `fuse()` → `handle_trigger` → `resolve("confirmed")`, so `fuse()` still fires every alert (R1/R4). Dedup by `msg_id`, one alert per phone alert id, cancel-before-SOS blocks the alert, rate limit counts only fresh verified packets, relay coordinates stored rounded to 2 decimals.
- **Safety fixes:** the fallback SMS path now skips unverified contacts (it previously texted every contact). Beacon alerts never call Gemini (Liaison and Review skipped).
- **Logged exception:** Beacon Link demo test alerts are published to the admin queue with `is_test=true`.
- **Config:** `BEACON_PRIVATE_KEY` (generate with `python scripts/gen_beacon_key.py`); beacon endpoints return 503 without it.
- **Tests:** `pytest -m "not live"` 555 → **628 passed**, 9 skipped (after a review fix pass: SOS retry on failure, race-proof dedup and rate limit, one alert per phone alert, demo packets never touch a real alert, relay trail never rejected, missing alert id rejected); the 1 failure is pre-existing (`test_mcp_live.py::test_trigger_test_alert_live_ignores_client_message`, test alert to an unverified contact → 403). Mobile `npm test` 61 → **75**, `tsc` clean in mobile and web-user.
- **Left:** Phase 3 web visualization (simulated scene plus real replay, admin chain), Phase 4 mobile BLE relay (dev build, foreground service, screens), Phase 5 verification and the 3-phone checklist.

## Beacon Link: Phase 3 web visualization (2026-09-28)

Plan: `docs/superpowers/plans/2026-09-28-beacon-link-plan-2-web-visualization.md`. Branch `feature/beacon-link-web`.

- **Shared scene model:** `frontend/mobile/src/beacon/beaconSim.ts` (pure, tested, copied verbatim to web-user and web-admin; a test keeps copies identical). Station layout from a seed, Bluetooth path by BFS within range, timed events, relay path for upload, replay of real deliveries, hop chain parsing. `packet.ts` gains `withHopCount`.
- **User web `/beacon` (new nav item "Beacon Link"):** animated subway cross-section (street with full signal, stairs, concourse, platform, train), your phone pulsing, helper phones appearing with signal strength, the encrypted packet travelling hop by hop with a lock badge, the uploader and tower lighting up, then "Your circle". "What a relay sees" shows the real ciphertext bytes. Timeline: Broadcasting, Relayed, Reached internet, Delivered. "I'm safe" sends a real cancel packet.
- **Real ending:** the page builds a genuine signed and sealed test packet in the browser and posts it to `/api/beacon/relay` when the simulated packet reaches internet. Labelled "Simulated relay, real delivery".
- **Real deliveries tab:** replays real beacon deliveries with their real hop timings. User alert detail and admin alert detail show a hop chain (Sender, relays, Uploader, SilentSignal, time between hops). Admin no longer dumps the raw beacon JSON under "Other fields".
- **Honesty rules:** never says texted unless the backend dispatched (zero verified contacts shows "nobody was texted"); backend down shows "Simulation only" with the reason; hop counts mean Bluetooth hops everywhere; the final node is "Your circle", never 112.
- **Verification:** mobile `npm test` 75 → **90**, `tsc` clean; web-user and web-admin `next build` clean. Browser end to end (headless Edge, Playwright script): **19/19** checks (real delivery, cipher view, user and admin hop chains, admin received the demo alert through the queue, replay, cancel records a cancel and creates no alert, 390 px width with no horizontal scroll, reduced motion with no travelling dot or pulse, no console errors) plus **4/4** with the user backend stopped. Screenshots in `docs/beacon-link/`.
- **Known limits:** replay positions are illustrative (only timings are real); demo relay coordinates are simulated around Mumbai CST; the Playwright MCP plugin needs Google Chrome, which is not installed here, so the checks ran through a scripted Edge session instead.
- **Left:** Phase 4 mobile BLE relay, Phase 5 3-phone verification.

## Beacon Link: Phase 4 Android relay, code complete (2026-09-28)

Plan: `docs/superpowers/plans/2026-09-28-beacon-link-plan-3-android-relay.md`. Branch `feature/beacon-link-ble`.

- **Native module** `frontend/mobile/modules/beacon-link` (Kotlin, Expo Modules API, Android only): foreground service ("SilentSignal Beacon Link active"), BLE advertising with a 4-byte packet hash in 128-bit service data, a GATT server serving the envelope from one read-only characteristic, scanning, and GATT reads of other phones' envelopes. Service UUID `5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1`.
- **Pure TypeScript** (tested): envelope and relay trail encoding (`envelope.ts`), relay rules (`relay.ts`: dedup, hop limit, 30 min age, 6 relays per minute, upload backoff 2 to 60 s, trail entry skipped rather than exceeding 512 bytes), and the controller (`beaconLink.ts`: device key in secure storage, cached server key, SOS, cancel, relay, upload queue).
- **App wiring:** offline code word countdown end and offline press-and-hold start broadcasting; "Beacon Link active" card with "I'm safe, stop"; broadcasting stops when the server confirms the alert; opt-in relay mode in Setup.
- **Laptop relay:** `scripts/beacon_laptop_relay.py` (bleak) makes a laptop the online relay for a one-phone test (`docs/beacon-link-device-test.md`).
- **Verification:** mobile `npm test` 90 → **114**, `tsc` clean, web export and Android JS bundle build; `pytest tests/tools` 16 passed (includes decoding TS-generated envelopes in Python).
- **Not verified yet:** the Kotlin module has not been compiled (no Android SDK on this PC; EAS build pending the user's Expo login) and nothing has run on a phone. Known device risks: scan filter behaviour on some phones, long GATT reads near 512 bytes, and `onNearby` event volume.
- **Limits:** Android only (no iOS background relay), Bluetooth range roughly 10 to 30 m underground, needs nearby users with relay mode on.
