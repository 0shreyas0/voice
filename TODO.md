# SilentSignal — Task List
> Flat checklist version of PROGRESS.md. Pick up the next unchecked item in the current active phase.  
> **Rule:** Check items off as they are completed. Do not remove items. Do not skip items within a phase.

---

## Pre-Build Architecture Decisions (Locked)

- [x] **Fusion Engine & Audio** — Hybrid: Local on-device VAD & dB silence detection in RN Expo + server-side STT & multi-signal fusion in FastAPI
- [x] **Push Provider** — FCM / Expo Push Notifications
- [x] **Message Queue** — Redis Streams
- [x] **Codeword Storage** — Plaintext (hackathon velocity)
- [x] **MCP Transport** — stdio (demo-ready)

---

## Current Active Work (2026-09-28)

- [x] **ACTIVE.1** — Reorganize the user dashboard navigation to Home, Alerts, Contacts, and History; keep Safe Places only on the Home screen.
- [x] **ACTIVE.2** — Add the safety phrase panel & editor inside the Alerts view alongside detection sensitivity, and create dedicated History view with incident and call conversation logs.
- [x] **ACTIVE.3** — Maintain mobile-first continuous audio/call distress monitoring architecture and align product flows with real platform capabilities.

---

## Phase A — Foundations

> **Gate:** No application code until all A.x items are checked.

- [x] **A.1** — Write `user_backend/db/schema.sql` (tables: users, devices, trusted_contacts, safety_config, alert_events, alert_dispatches, sessions). Run migrations.
- [x] **A.2** — Write and run seed script: 1 test user, 1 test contact, 1 safety_config row. Verify via SELECT.
- [x] **A.3** — Write `admin_backend/db/admin_schema.sql` (tables: admin_accounts, admin_alert_records, routing_rules, audit_log, analytics_daily_rollup). Run against separate Postgres.
- [x] **A.4** — Seed admin accounts: 1 super_admin, 1 admin, 1 operator. Passwords must be hashed.
- [x] **A.5** — Stand up Redis (user backend). Smoke-test: SET key EX 30, GET key, confirm expiry.
- [x] **A.6** — Stand up Redis (admin backend, separate DB index/instance). Same smoke-test.
- [x] **A.CHECKPOINT** — Verify all four stores reachable independently. Log result in PROGRESS.md.

---

## Phase B — User Backend Core

> **Gate:** Phase A checkpoint must pass first.

- [x] **B.1** — Implement `POST /api/auth/signup`. Tests: valid signup works, duplicate email returns 4xx.
- [x] **B.2** — Implement `POST /api/auth/login`. Tests: valid login returns token, wrong password returns 4xx.
- [x] **B.3** — Implement auth middleware. Tests: no token → 401, invalid token → 401, valid token → passes.
- [x] **B.4** — Implement `GET /api/contacts`, `POST /api/contacts`, `DELETE /api/contacts/{id}`. Test: user A cannot delete user B's contact (ownership scoping test — write it explicitly).
- [x] **B.4.1** — Implement recipient OTP verification for trusted emergency contacts (`POST /api/contacts/{id}/send-otp`, `POST /api/contacts/{id}/verify-otp`). Ensure unverified contacts require recipient OTP consent before alert dispatch.
- [x] **B.5** — Implement `user_backend/services/collision_check.py` as a pure function. Unit tests: exact match → fail, phonetic match → fail (use Soundex/Metaphone or simple edit-distance), generic word ("help") → fail, valid distinct pair → pass.
- [x] **B.6** — Wire `collision_check` into `PUT /api/config/codeword` and `PUT /api/config/cancelword`. Test: colliding pair → 4xx with reason string (not silent failure).
- [x] **B.7** — Implement `PUT /api/config/sensitivity`. Test: value outside enum → 4xx.
- [x] **B.8** — Implement `POST /api/alerts`, `GET /api/alerts` (paginated, since/limit), `GET /api/alerts/{id}`. Test with fixture alert rows.
- [x] **B.9** — Implement `GET /api/status`, `GET /api/config` (masked codeword).
- [x] **B.CHECKPOINT** — Run full auth → contacts → config → alerts flow via script, zero manual DB edits. Log result in PROGRESS.md.

---

## Phase C — Detection + Dispatch

> **Gate:** Phase B checkpoint must pass first. (OQ-4 resolved: locked decision #4, hybrid.)

- [x] **C.1** — Implement `user_backend/services/fusion_engine.py`: pure function `fuse(signals, sensitivity_level) -> {trigger: bool, confidence_breakdown: dict}`. No I/O anywhere inside this function.
- [x] **C.2** — Write `fixtures/fusion_engine_cases.json`. Required cases: clear trigger, clear non-trigger, borderline-low sensitivity, borderline-medium sensitivity, borderline-high sensitivity, codeword-forces-trigger-regardless-of-scores (×2 variants), plus 3 edge cases of your choice. All must pass.
- [x] **C.3** — Wire calling layer: on trigger=true → write alert_events row → start cancel-window countdown (duration from config) → only after countdown expires without cancelword → proceed to dispatch.
- [x] **C.4** — Implement `render_fallback(user_name, timestamp, location_link) -> str` standalone function. Unit test: all three fields present in output.
- [x] **C.5** — Implement `user_backend/services/sms_dispatch.py`: `send_sms(to, message, is_test=False)` returning `{status, provider_id, error}`. Backed by Twilio.
- [ ] **C.6** — Test send_sms against Twilio sandbox. Confirm real SMS received on test phone.
- [x] **C.7** — Implement `user_backend/services/push_dispatch.py`: `send_push(device_token, payload)` returning `{status, provider_id, error}`. _(removed 2026-09-27 — user decision: not demonstrable)_
- [x] **C.8** — Implement `user_backend/services/alert_queue_producer.py`: after trigger/resolve, publish `{alert_event_id, user_id, triggered_at, confidence_breakdown, location_lat, location_lng}` to queue.
- [x] **C.9** — Write throwaway consumer script (not part of app) that prints queue messages. Verify M11 in isolation.
- [ ] **C.CHECKPOINT** — Fixture alert end-to-end: fusion trigger → alert_events row → countdown expires → SMS sent → queue message observed. Log result in PROGRESS.md.

---

## Phase D — AI Agents

> **Gate:** Phase C checkpoint must pass first.

- [x] **D.1** — Implement `agents/shared_tool_loop.py`: `run_agent(system_prompt, tools, tool_dispatch_fn, messages) -> str`. Test: toy echo tool works through the loop.
- [x] **D.2** — Implement `agents/onboarding_agent.py` using shared loop + §5.1 tools. Manual test A: valid codeword/cancelword pair → saves, confirms. Manual test B: colliding pair → agent warns, proposes alternatives, waits.
- [x] **D.3** — Implement `agents/liaison_agent.py`. Architecture: `render_fallback` called first → result held → LLM call attempted (3s hard timeout) → if LLM output passes field-presence validator, use it; otherwise send the held fallback.
- [x] **D.4** — Test D.3 with forcibly broken LLM (bad API key): fallback SMS sends, `used_fallback_template=true` in DB.
- [x] **D.5** — Test D.3 happy path: real LLM call succeeds, role-tailored message, `used_fallback_template=false`.
- [x] **D.6** — Implement `agents/review_agent.py` as single completion call (no tool loop). Test against example from MASTER_PROMPT.md §5.4.
- [x] **D.7** — Implement `agents/companion_agent.py`. Provision backend token with read-only scope at DB/API-key level. Test: write call with this token → 403 from backend. _(removed 2026-09-27 — user decision: not demonstrable)_
- [x] **D.CHECKPOINT** — Each agent runs independently via a script. Log result in PROGRESS.md.

---

## Phase E — MCP Server

> **Gate:** Phase D checkpoint must pass first.

- [x] **E.1** — Scaffold `mcp_server/mcp_server.py` with exactly the 9 tools from MASTER_PROMPT.md §6.1. Confirm tool list matches exactly.
- [x] **E.2** — Implement all 9 tools delegating to User Backend REST endpoints. Zero new business logic in MCP layer.
- [x] **E.3** — Hard-code `TEST_ALERT_TEMPLATE` in server code. Write test: attempt to pass custom message arg to `trigger_test_alert` → confirmed ignored/rejected.
- [ ] **E.4** — Test locally: stdio transport + Claude Desktop MCP config pointed at running server. Manually verify all read tools work.
- [x] **E.5** — Add OAuth gating: exchange token at connection time. Test: two different OAuth sessions cannot access each other's `get_alert_history`.
- [ ] **E.CHECKPOINT** — Claude Desktop: "what was my last alert about?" works. "add my roommate as a backup contact" works. Log result in PROGRESS.md.

---

## Phase F — Admin Backend

> **Gate:** Phase C checkpoint must pass first (queue must be running).

- [x] **F.1** — Implement admin auth endpoints + RBAC middleware (super_admin / admin / operator roles). Test: operator token → super_admin route → 403.
- [x] **F.2** — Implement alert-queue consumer: subscribe, write message into `admin_alert_records`. Idempotency: `source_alert_event_id UNIQUE` — redelivery must not create duplicate. Test with fixture message.
- [x] **F.3** — Implement `PATCH /admin/alerts/{id}/acknowledge` and `PATCH /admin/alerts/{id}/status`. Test: status transitions persist, role gates enforced (operator can acknowledge, only admin+ can close).
- [x] **F.4** — Implement `route(alert_record, routing_rules) -> action` as pure function. Write `fixtures/routing_engine_cases.json` covering: assign-available-operator, escalate-unacknowledged, route-by-location, route-by-severity. All fixture cases pass.
- [x] **F.5** — Wire Routing Engine into queue consumer loop. Test: after record is written, routing fires and applies action.
- [x] **F.6** — Implement analytics rollup as a scheduled job writing `analytics_daily_rollup`. Test: seed a day's fixture alerts, run rollup, row matches expected aggregates.
- [x] **F.7** — Implement `record_audit(actor_id, action, target_type, target_id, details)`. Wire into every write path in F.3/F.5. Test: every mutating admin endpoint → exactly one audit row.
- [x] **F.8** — Implement health endpoints: `/health/postgres`, `/health/redis`, `/health/queue`, aggregate `/health`. Test: stop Redis → `/health/redis` flips to unhealthy within poll interval.
- [x] **F.CHECKPOINT** — Full flow: fixture alert published → admin DB record → routed → acknowledged → audit row → next analytics rollup reflects it. Log result in PROGRESS.md.

---

## Phase G — Frontends

> **Gate:** Phases B ✅ C ✅ F ✅ must all be complete.

- [x] **G.1** — User Web App: signup/login screen. Connects to M5 endpoints.
- [x] **G.2** — User Web App: trusted contacts management (add, list, delete). Connects to M6 contacts endpoints.
- [x] **G.3** — User Web App: codeword/cancelword setup. Surfaces API collision-check errors — does NOT re-implement the check client-side.
- [x] **G.4** — User Web App: sensitivity setting. Connects to M6 sensitivity endpoint.
- [x] **G.5** — User Web App: alert history list (paginated) + alert detail view with summary_text. Connects to M8 endpoints.
- [x] **G.6** — Admin Web App: operator login. Connects to M17 auth endpoint.
- [x] **G.7** — Admin Web App: dashboard — active alerts list. Connects to M19 alert management endpoints.
- [x] **G.8** — Admin Web App: alert detail + acknowledge action. Connects to M19 PATCH endpoint.
- [x] **G.9** — Admin Web App: analytics view reading `analytics_daily_rollup`. Connects to M21 endpoint.
- [x] **G.10** — Admin Web App: audit log viewer. Connects to M22 endpoint.
- [x] **G.11** — Mobile App: onboarding flow (Onboarding Agent chat or plain form fallback).
- [x] **G.12** — Mobile App: protected-session screen showing Session Companion Agent status. _(companion part removed 2026-09-27 — user decision)_
- [x] **G.13** — Mobile App: background detection loop (calls M9 fusion engine).
- [x] **G.14** — Mobile App: trigger/cancel/confirm UI.
- [ ] **G.CHECKPOINT** — No-codebase-knowledge person can complete full flow end-to-end using only UIs. Log result in PROGRESS.md.

---

## Demo Prep

- [x] **DEMO.1** — Run full demo script (MASTER_PROMPT.md §12) once, dry run, note failures _(done 2026-09-27 at API level — see PROGRESS → demo dry run)_
- [x] **DEMO.2** — Fix all demo-script failures _(Liaison deadline fixed with a fast model; remaining failures are Gemini quota/overload)_
- [ ] **DEMO.3** — Run full demo script again, confirm clean pass
- [x] **DEMO.4** — Safety guardrail checklist (MASTER_PROMPT.md §9) — all 10 items confirmed with passing tests _(9/9 applicable items have passing tests/evidence; item 4 N/A after Companion removal)_
---

## Stealth redesign + Safe Havens (2026-09-27)

- [x] **SR.1** — Mellow Stealth design tokens (no red/orange; DM Sans + DM Mono) in web-user, web-admin and mobile.
- [x] **SR.2** — Safe Havens plugin: pure types/service/config + sample provider + unit tests; droppable (verified by deleting it and re-typechecking).
- [x] **SR.3** — Manual trigger through the fusion engine (`manual_trigger` signal, fixtures, detection-flow tests, admin severity high).
- [x] **SR.4** — Mobile on Uniwind + HeroUI Native: intro → auth → Journey Hub (map + dropdown, wave, circle, hold-to-notify), setup restyle, haptics.
- [x] **SR.5** — User web app on Tailwind v4 + HeroUI v2: dashboard, `/safe-places`, alerts, contacts, settings.
- [x] **SR.6** — Admin console full 4C redesign on Tailwind v4 + HeroUI v2.
- [ ] **SR.7** — Run the mobile app on a real Android device: WebView map + OSM tiles, haptics, HeroUI popovers, fonts, hold-to-notify end to end.
- [ ] **SR.8** — Exercise admin write actions (acknowledge, assign, status, rules CRUD, rollup) and the operator-role view in the new console.
- [x] **SR.9** — Safe Havens now uses a real OpenStreetMap provider (Overpass places + OSRM foot routing, labelled straight-line fallback) on mobile and web-user, replacing the sample provider; production tile provider still open.

---

## Mock purge, real telemetry HUD, Safe Havens on OpenStreetMap (2026-09-27)

- [x] **MP.1** — Remove `DeveloperPanel` and fixture-audio playback from mobile `SessionScreen`; microphone is the only signal source. Fixtures remain test-only. Verified web export bundles zero fixture audio.
- [x] **MP.2** — Add Real-Time Acoustic Telemetry HUD + Security Phrase card to the mobile session screen.
- [x] **MP.3** — Replace Safe Havens sample provider with an OpenStreetMap provider (Overpass places + OSRM foot routing, labelled straight-line fallback) on mobile and web-user; availability only from OSM tags; no fake origin.
- [x] **MP.4** — Web-user hub: replace evaluation sandbox with a Live Acoustic Telemetry card; manual SOS sends only the real `manual_trigger` signal, no fabricated stress values.
- [x] **MP.5** — Fix `/login` redirect-during-render warning (moved to `useEffect`) and rename mobile IntroScreen eyebrow "Sample route" → "Example walk".
- [x] **MP.CHECKPOINT** — mobile `npm test` 33/33, `tsc --noEmit` clean both apps, web-user `next build` OK, backend `pytest -q` 494 passed / 9 skipped, `scripts/e2e_full_flow.py` PASS (SMS dry-run, Liaison fallback template), Playwright screenshots of both frontends. Known limitation: OSM/OSRM endpoints unreachable from this cloud sandbox, so the new provider is verified via unit tests only — needs an on-device check.
- [ ] **SR.9** — Choose a production tile provider (CARTO key or other) and, if wanted, a real places/directions provider for Safe Havens.

## DSP distress engine (2026-09-28)

- [x] **DSP.1** — `compute_baseline` (median-relative, gain invariant) + `ss:baseline:{user_id}` via `/session/start`; tests for ±10 dB invariance.
- [x] **DSP.2** — Rolling 10 s ambient floor (speech-gated, σ < 2.5 dB) on the phone → `ambient_floor_db` → breath band on the server.
- [x] **DSP.3** — YIN pitch on web (`src/audio/yinPitch.ts`) → `f0_hz` → pitch jitter in stress; `extract_f0_pyin` + octave-stability test.
- [x] **DSP.4** — On-device Vosk-WASM transcription replaces the Web Speech API; offline code word → local countdown, carried transcript re-sent online.
- [x] **DSP.5** — 8 s calm-voice calibration step in Setup.
- [x] **DSP.6** — Browser acceptance: no audio uploads; offline code word shows the 30 s countdown; offline cancel word calls it off _(automated: `scripts/acceptance-web-offline.ts`, 31/31)_
- [x] **DSP.7** — Tune against real voices (9 voices vs pYIN): YIN 0.20/0.20, robust pitch spread, default jitter baseline 25 Hz, pYIN Viterbi voicing.
- [x] **DSP.8** — Load `vosk-browser` on demand, prewarmed on mount (main web bundle 8.6 → 2.8 MB).
- [x] **DSP.9** — Native: calibration persisted (expo-file-system); on-device speech recognition when supported; Expo Go no longer crashes on the missing speech module.
- [ ] **DSP.10** — Native pitch via expo-audio `useAudioStream` — test on real iOS/Android phones that it can share the mic with expo-speech-recognition first.
- [ ] **DSP.11** — Offline countdown copy: "Your circle will hear from you in 0:30" is not true offline (they're told once back online).
## Beacon Link (2026-09-28)

- [x] **BL.0** Dependency graph (`scripts/dep_graph.py`, `docs/dependency-graph.md`, `--impact`)
- [x] **BL.1** Packet format and crypto, TS + Python, cross-language vectors
- [x] **BL.2** Backend: tables, endpoints, pure checks, verified-contact fix, no LLM on beacon alerts
- [x] **BL.3** Web visualization: simulated relay scene with real delivery, replay of real deliveries, admin chain view
- [ ] **BL.4** (code complete, device test pending) Mobile BLE relay (Android dev build, foreground service, sender/helper/settings screens, simulate mode)
- [ ] **BL.5** Verification: full test runs, 3-phone checklist, known limits
