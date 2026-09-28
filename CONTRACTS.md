# SilentSignal — Implementation Contracts
> Pins the interfaces between role agents so phases can be built in parallel.
> `MASTER_PROMPT.md` is the spec; this file fills its gaps (marked **GAP-FILL**) and fixes
> names/shapes it leaves open. If you believe a contract here is wrong, report it — do not silently diverge.

---

## Removed features (user decision, 2026-09-27)

Removed because they could not be demonstrated end to end: **push notifications** (no device registration
existed; alerts are SMS-only), the **Liaison contact-reply follow-up** (`escalate_to_next_contact`,
`log_contact_reply` — no inbound SMS path), the **Session Companion** agent with its read-only token endpoint,
and unused config (`MCP_OAUTH_*`, `EMERGENCY_SERVICES_WEBHOOK_URL`, `FCM_SERVER_KEY`). The spec in
`MASTER_PROMPT.md` still describes them; this file and the code are authoritative.

## Beacon Link decisions (user decision, 2026-09-28)

- Test alerts are normally never published to the queue. **Exception:** Beacon Link demo alerts (`confidence_breakdown.source == "beacon_link"` and `is_test = true`) are published with `is_test = "true"`, so the admin chain view can be demoed. Admin already hides test alerts by default.
- Beacon Link alerts never call an LLM: the Liaison and Review agents are skipped; contacts get the deterministic fallback template (or the `[TEST] Beacon Link demo` template).
- The fallback SMS path only sends to contacts with `is_verified = true` (it previously sent to every contact).

---

## 0. Environment & Conventions

- **Project root = repo root.** Code lives at `user_backend/`, `admin_backend/`, `agents/`, … (no `silentsignal/` folder).
- **Python:** `.venv/Scripts/python` (3.14). Run modules from repo root with `-m`. Tests: `.venv/Scripts/python -m pytest tests/<area> -q`.
- **Do not edit `requirements.txt`.** If you need a new package, `pip install` it into `.venv` and list it in your final report.
- **Do not edit `PROGRESS.md`, `TODO.md`, `AGENTS.md`, `MASTER_PROMPT.md`, `CONTRACTS.md`.** Report results; the orchestrator updates tracking docs.
- **Do not `git commit`.** The orchestrator handles version control.
- **Stay inside your owned paths (§9).** Need a change elsewhere? Report it instead.

### Data stores (docker compose — already running and seeded)
| Store | URL (from `.env`) | Access helper |
|---|---|---|
| User Postgres | `USER_DATABASE_URL` (localhost:5442) | `user_backend.db.database.get_conn()` |
| Admin Postgres | `ADMIN_DATABASE_URL` (localhost:5443) | `admin_backend.db.database.get_conn()` |
| User Redis + alert queue stream | `USER_REDIS_URL` / `ALERT_QUEUE_URL` (localhost:6389) | `user_backend.db.database.get_redis()` |
| Admin Redis | `ADMIN_REDIS_URL` (localhost:6390) | `admin_backend.db.database.get_redis()`; queue: `get_queue_redis()` |

Settings: `user_backend.config.get_settings()` / `admin_backend.config.get_settings()` (uncached; tests may set env vars).
DB style: psycopg 3, sync, dict rows, `%s` params. FastAPI routes are sync `def`. Connections commit on context exit.

### Import boundaries
- `admin_backend` never imports `user_backend` (and vice versa). They talk only via the queue.
- `agents/` and `mcp_server/` never touch a DB directly — every read/write goes over the user backend REST API.
  Only allowed direct imports from `user_backend`: the pure functions `render_fallback`, `location_link` in `user_backend.services.sms_dispatch`,
  and `user_backend.config.get_settings` (env reads only).
- Service-to-service URLs use `127.0.0.1`, not `localhost`: on Windows, `localhost` tries IPv6 first and adds ~2s per new connection.
- The user backend imports `agents.liaison_agent.run_liaison` and `agents.review_agent.review_alert` **lazily** inside try/except (agents may degrade; detection + SMS must not).

### Seed credentials
| Who | Email | Password |
|---|---|---|
| Test user | `demo@silentsignal.dev` | `demo-password-123` (contact: Priya, +15555550100, primary) |
| super_admin | `super@silentsignal.dev` | `super-password-123` |
| admin | `admin@silentsignal.dev` | `admin-password-123` |
| operator | `operator@silentsignal.dev` | `operator-password-123` |
| system (audit actor for automated actions, cannot log in) | `system@silentsignal.internal` | — |

### Ports
| Service | Port |
|---|---|
| User backend (`uvicorn user_backend.main:app`) | 8000 |
| Admin backend (`uvicorn admin_backend.main:app`) | 8001 |
| Agents service (`uvicorn agents.server:app`) | 8002 |
| web-user (Next.js) | 5173 |
| web-admin (Next.js) | 5174 |
| mobile (Expo web) | 8081 |

Agents that need a *temporary* live server for their own tests use a private port and kill it afterwards:
user-backend 8010, detection 8020, admin 8011, ai-layer 8030, mcp 8040. Prefer in-process `fastapi.testclient.TestClient`.

### Tests
- Location: `tests/user_backend/`, `tests/detection/`, `tests/admin_backend/`, `tests/agents/`, `tests/mcp_server/`.
- Tests run against the real dev databases. **Never truncate tables.** Create uniquely-named data (`f"{uuid4()}@test.dev"`) so parallel runs don't collide.
- Automated tests never hit real Twilio/Gemini. Tests needing real credentials use `@pytest.mark.live` and `pytest.skip` when the key is missing.
- Errors use FastAPI's shape: `{"detail": "..."}`. Pydantic validation → 422. IDs are UUID strings. Timestamps are ISO 8601 with offset.

---

## 1. User Auth (owner: AGENT-USER-BACKEND)

- JWT HS256 with `USER_JWT_SECRET`. Claims: `sub` (user_id), `sid` (session id), `scope` (always `"full"`), `exp`.
- Each issued token inserts a `sessions` row: `token_hash = sha256(token).hexdigest()`, `scope`, `expires_at`.
  Validation checks signature, expiry, **and** a matching unexpired session row with the same scope.
- Header `Authorization: Bearer <token>`. Missing / malformed / expired / unknown session → **401**.
- Internal service calls: header `X-Internal-Key: <INTERNAL_API_KEY>`; wrong/missing → 401.
- Provided in `user_backend/auth.py`:
  - `get_current_user(request) -> CurrentUser` (dataclass: `id, email, name, scope`) — FastAPI dependency.
  - `require_internal(request) -> None` — dependency for internal endpoints.
  - `get_user_or_internal(request) -> CurrentUser | None` — accepts either; returns `None` for internal callers.

---

## 2. User REST API

Objects:
- **Contact** `{id, name, phone, role, priority_order, created_at}`
- **Alert** `{id, triggered_at, resolved_at, resolution, resolution_method, confidence_breakdown, location_lat, location_lng, is_test, summary_text, queue_published_at}`
- **AlertDetail** = Alert + `dispatches: [{id, contact_id, contact_name, message_sent, sent_via, sent_at, used_fallback_template, contact_reply, delivery_status}]`
- **Config** `{codeword_set, cancelword_set, codeword_masked, cancelword_masked, sensitivity_level}` — masked = first char + `*` per remaining char (spaces kept), `null` when unset.

### 2.1 Owner: AGENT-USER-BACKEND (`routes/auth.py`, `contacts.py`, `config.py`, `alerts.py`, `status.py`, `internal.py`)
| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/api/auth/signup` | — | `{email, password (≥8), name}` | 201 `{access_token, token_type:"bearer", user:{id,email,name}}`; creates default `safety_config` row. 409 duplicate email |
| POST | `/api/auth/login` | — | `{email, password}` | 200 same shape. 401 bad credentials |
| GET | `/api/auth/me` | user | — | `{id, email, name}` |
| GET | `/api/contacts` | user | `?redact_phone=true` optional | `[Contact]` ordered by `priority_order, created_at`. Redacted phone = `"***"` + last 4 digits |
| POST | `/api/contacts` | user | `{name, phone, role? = "other", priority_order? = 0}` | 201 Contact. 409 duplicate phone for this user. 422 bad phone (`^\+?[0-9]{7,15}$` after stripping spaces/dashes/parens) or bad role (`primary`/`secondary`/`workplace`/`other`) |
| DELETE | `/api/contacts/{id}` | user | — | 204. 404 if missing **or owned by someone else** (don't leak existence) |
| GET | `/api/config` | user | — | Config |
| PUT | `/api/config/codeword` | user | `{phrase}` | 200 Config. **400** `{"detail": "<reason>"}` on collision/generic word. 422 empty or >60 chars. Stored trimmed, lower-cased, whitespace-collapsed |
| PUT | `/api/config/cancelword` | user | `{phrase}` | same as codeword |
| PUT | `/api/config/sensitivity` | user | `{level}` | 200 Config. 422 outside `low`/`medium`/`high` |
| POST | `/api/alerts` | user | `{triggered_at?, confidence_breakdown?, location_lat?, location_lng?, is_test? = false}` | 201 Alert. Record only — no dispatch, no queue publish (M8) |
| GET | `/api/alerts` | user | `?since=&before=&limit=10` (1–100) | `{items:[Alert], next_before: iso \| null}`, newest first. `since`: triggered_at ≥ since; `before`: triggered_at < before (cursor) |
| GET | `/api/alerts/latest/summary` | user | — | `{alert_id, triggered_at, resolution, summary_text}` for newest non-test alert. 404 if none. Declare **before** `/api/alerts/{id}` |
| GET | `/api/alerts/{id}` | user | — | AlertDetail. 404 if missing or not owned |
| GET | `/api/status` | user (read ok) | — | `{protection_active, protection_started_at, sensitivity_level, pending_alert: {alert_event_id, dispatch_at} \| null, active_alert_id}` — reads Redis keys §4 |
| GET | `/api/internal/alerts/{id}/context` | internal | — | `{alert: AlertDetail, user:{id,name,email}, contacts:[Contact], location_link}` — **GAP-FILL** for Liaison + Review agents |
| PUT | `/api/internal/alerts/{id}/summary` | internal | `{summary_text}` | 200 Alert — **GAP-FILL**: §5.4 says write summary via API |

### 2.2 Owner: AGENT-DETECTION (`routes/detection.py`, `routes/dispatch.py`) — **GAP-FILL** (spec has no detection entry point)
| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/api/detection/session/start` | user | optional `{calibration_db?: [float] (≤2000, finite), calibration_f0_hz?: [float] (≤2000, finite)}` — no body still works | `{protection_active: true, protection_started_at, baseline: {voiced_db, breath_db_low, breath_db_high, level_calm_db, level_loud_db, baseline_f0_hz, jitter_baseline_hz} \| null, keywords: {codeword, cancelword}}`. `calibration_db` (6–10 s calm speech, one dBFS per frame) → `compute_baseline()` stored in `ss:baseline:{user_id}` (JSON, `EX 7200`); `baseline` = the one currently stored. `keywords` are plaintext (locked decision) so the phone can spot the code word on-device when offline |
| POST | `/api/detection/session/stop` | user | — | `{protection_active: false}`; also deletes `ss:baseline:{user_id}` |
| POST | `/api/detection/evaluate` | user | `{stress?, breathing?, silence_seconds?, amplitude_db?: [float], frame_ms?: int, ambient_floor_db?: float (-160..0), f0_hz?: [float ≥ 0] (same length as amplitude_db, 0 = unvoiced), transcript?, location_lat?, location_lng?, manual_trigger?: bool}` | `{trigger, confidence_breakdown, alert_event_id, cancel_window_seconds, dispatch_at, cancelled_alert_id, pending_alert_id}` (nullable fields `null` when n/a). 409 if protection not active. 422 if `f0_hz` is sent without `amplitude_db` or with a different length |
| POST | `/api/alerts/{id}/resolve` | user (owner) or internal | `{resolution, resolution_method?}` | 200 Alert. 409 already resolved. Users may send `cancelled` or `confirmed`; internal may send any |
| POST | `/api/alerts/{id}/dispatch` | **internal only** | `{contact_id, message, sent_via?: "sms", used_fallback_template: bool}` | 201 `{dispatch_id, delivery_status, provider_id, error}`. 404 contact not owned by alert's user. 409 alert cancelled |
| POST | `/api/test-alert` | user (full) | `{contact_id}` — extra fields **rejected (422)** | 201 `{alert_event_id, dispatch_id, message_sent, delivery_status}`. Message is always the hard-coded `TEST_ALERT_TEMPLATE`. Creates `is_test=true` alert, never published to queue |

`/api/detection/evaluate` behaviour, in order:
1. If a pending alert exists and `transcript` matches the cancel word → resolve it `cancelled` / `resolution_method="cancelword"`, return `cancelled_alert_id`, `trigger=false`.
2. If `amplitude_db` given → `extract_features(amplitude_db, frame_ms, baseline, ambient_floor_db, f0_hz)` computes stress/breathing/silence, with `baseline` read from `ss:baseline:{user_id}` (fixed defaults when absent), `ambient_floor_db` (client's rolling 10th-percentile noise floor) moving the breath band, and `f0_hz` adding pitch jitter to stress; explicitly supplied fields win.
3. `codeword_used = phrase_in_transcript(codeword, transcript)`; `manual_trigger` (default false) is passed through — the mobile app's press & hold "notify circle" control sends it, then calls `resolve` with `confirmed` to dispatch without waiting out the countdown.
4. `fuse(signals, sensitivity_level)`.
5. If `trigger` and no pending/active alert → `create_alert_event` → set pending key → start countdown → publish `triggered` queue event (non-blocking). If one is already pending/active, return its id in `pending_alert_id` without creating another.

Countdown expiry (`alert_trigger.on_countdown_expired`): re-read the alert; if resolved → stop. Else dispatch:
if `LIAISON_ENABLED`, call `agents.liaison_agent.run_liaison(alert_event_id)` guarded by try/except + an overall deadline;
then **every verified contact still lacking a dispatch row gets the fallback template** via the same dispatch service. Set `ss:active_alert`.

### 2.4 Owner: AGENT-DETECTION (`routes/beacon.py`): Beacon Link

Spec: `docs/superpowers/specs/2026-09-28-beacon-link-design.md`. All four endpoints return **503** when `BEACON_PRIVATE_KEY` is missing or not a base64 32-byte X25519 key.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/api/beacon/public-key` | none | none | `{public_key (base64 X25519), version: 1}` |
| POST | `/api/beacon/devices` | user | `{device_id (8..64 chars), public_key (base64, 32-byte Ed25519)}` | 201 `{device_id, public_key}`. Same user re-registering replaces the key. 409 if the device belongs to another user. 422 bad key |
| POST | `/api/beacon/relay` | any signed-in user | `{packet_b64 (≤1024), relay_path: [{relay, seen_at, lat?, lng?}] (≤256 entries)}`. `relay_path` is untrusted display data: never rejected, only cleaned (non-objects dropped, bad values set to null, relay ids cut to 16 chars) and truncated to 16 hops | 200 `{accepted, duplicate, reason, alert_event_id}` |
| GET | `/api/alerts/{id}/beacon` | owner | none | `[{msg_id, packet_type, hop_count, relay_path, packet_created_at, received_at}]`. 404 if missing or not owned |

Relay `reason` values: `ok`, `malformed` (also: missing, empty, non-string or over-64-char `aid`), `busy` (a test packet while the user already has a pending or active alert: nothing is changed), `unknown_device`, `device_mismatch`, `bad_signature`, `header_mismatch`, `hop_limit`, `expired` (older than 1800 s or more than 300 s in the future), `replay` (returned with `accepted: true, duplicate: true`), `rate_limited` (10 accepted packets per device per minute), `already_dispatched` (cancel after the alert went out), `cancelled_before_delivery` (SOS whose cancel arrived first).

Relay flow: decrypt, `check_beacon_packet`, insert `beacon_deliveries` (unique `msg_id`: the single winner of concurrent uploads), rate limit the winner only (limited → row deleted), then under a per-`(user, aid)` lock (striped in-process locks) find or start the alert; if starting fails the row is deleted so a later upload can retry. For a new SOS: `fuse(beacon_signals(payload))` with `confidence_breakdown.source = "beacon_link"` and `confidence_breakdown.beacon = {hop_count, relay_path, packet_created_at, received_at, battery}` → `handle_trigger(..., is_test=payload.test)` → `resolve(..., "confirmed", "beacon_link")` (dispatch now). Relay coordinates are stored rounded to 2 decimals.

On the air (Phase 4): envelope = `packet_len (uint16 BE) | packet | count (uint8) | count x 12-byte trail entries` (`relay_id 4 | seen_at uint32 | lat*100 int16 | lng*100 int16`, `0x7FFF` unknown). BLE service `5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1`, packet characteristic `5e1e0001-...`; advertising carries the service UUID plus a 4-byte packet hash (`00000000` = presence). Phones relay unless seen, `hop_count >= ttl`, older than 1800 s, or over 6 relays a minute; the uploader appends itself to `relay_path`.

Packet (big-endian): `version (1) | type (1: 1 sos, 2 cancel) | msg_id (16) | created_at (4, unix s) | ttl (1) | hop_count (1) | sealed box`. Sealed box (libsodium `crypto_box_seal`) to the backend key holds compact JSON `{v, t, mid, ca, dev, uid, aid, r?, lat, lng, acc, fix, bat, test}` followed by a 64-byte Ed25519 signature over that JSON. Max packet 512 bytes. Cross-language vectors: `fixtures/beacon_vectors.json` (test keys only).

---

## 3. Shared Python Function Contracts

| Function | Module (owner) | Contract |
|---|---|---|
| Repository helpers | `user_backend/repo.py` (USER-BACKEND) | `get_user(user_id)`, `get_safety_config(user_id)` (plaintext words), `list_contacts(user_id)`, `get_contact(user_id, contact_id)`, `create_alert_event(user_id, *, triggered_at=None, confidence_breakdown=None, location_lat=None, location_lng=None, is_test=False)`, `get_alert_event(alert_id, user_id=None)`, `resolve_alert_event(alert_id, resolution, resolution_method=None)` → row or `None` if already resolved (atomic `WHERE resolved_at IS NULL`), `mark_queue_published(alert_id)`, `create_dispatch(alert_event_id, contact_id, message_sent, sent_via, used_fallback_template, delivery_status)`, `list_dispatches(alert_event_id)` (with `contact_name`), `set_summary(alert_id, summary_text)`. All return dicts (UUIDs/datetimes as Python types). **The only code that writes these tables.** |
| `collision_check(codeword: str \| None, cancelword: str \| None) -> tuple[bool, str]` | `user_backend/services/collision_check.py` (USER-BACKEND) | Pure. `(True, "")` = acceptable; `(False, reason)` otherwise. Checks: generic words (either phrase), exact/near-exact match, edit-distance similarity, phonetic similarity (Metaphone/Soundex via `jellyfish`). **Must reject the demo pair `"is dinner ready"` / `"not right now"`** (content words *ready*/*right* are phonetically identical). |
| `fuse(signals: dict, sensitivity_level: str) -> {"trigger": bool, "confidence_breakdown": dict}` | `user_backend/services/fusion_engine.py` (DETECTION) | Pure, deterministic, zero I/O, zero LLM. Signals: `stress` 0–1, `breathing` 0–1 (irregularity), `silence_seconds` ≥0, `codeword_used` bool, `manual_trigger` bool. Breakdown contains at least `stress, breathing, silence_seconds, codeword_used, manual_trigger, score, threshold, sensitivity_level, indicators` (list of fired indicator names). Codeword or manual trigger forces trigger (`reason` `codeword` / `manual`). Otherwise requires ≥2 indicators and score ≥ sensitivity threshold. |
| `extract_features(amplitude_db: list[float], frame_ms: int, baseline: dict \| None = None, ambient_floor_db: float \| None = None, f0_hz: list[float] \| None = None) -> {"stress", "breathing", "silence_seconds"}` | `user_backend/services/audio_features.py` (DETECTION) | Pure. Server-side analysis of the on-device amplitude (+ optional pitch) envelope (locked hybrid decision). Omitted args = the fixed defaults. |
| `compute_baseline(calibration_frames_db: list[float], calm_f0_samples: list[float] \| None = None) -> dict` | `user_backend/services/calibration.py` (DETECTION) | Pure. Per-user thresholds from a calm-voice clip, relative to its median level; defaults when empty or silent. |
| `phrase_in_transcript(phrase: str, transcript: str) -> bool` | `user_backend/services/phrase_match.py` (DETECTION) | Pure, tolerant of case/punctuation and small STT errors. |
| `render_fallback(user_name, timestamp, location_link) -> str` | `user_backend/services/sms_dispatch.py` (DETECTION) | Pure. Exactly the §5.3 template. |
| `location_link(lat, lng) -> str` | same | `https://maps.google.com/?q={lat},{lng}` or `"location unavailable"` |
| `send_sms(to, message, is_test=False) -> {"status": "sent"\|"failed"\|"dry_run", "provider_id", "error"}` | same | Twilio, explicit timeout (≤5s), capped retry with backoff; dry-run when `settings.sms_dry_run`. `delivery_status` mapping: sent→`sent`, failed→`failed`, dry_run→`unknown`. |
| `publish_alert_event(alert: dict, event_type: "triggered"\|"resolved") -> str \| None` | `user_backend/services/alert_queue_producer.py` (DETECTION) | Returns stream id; **never raises** (log + `None`). Caller then calls `mark_queue_published`. |
| `run_liaison(alert_event_id: str) -> list[dict]` | `agents/liaison_agent.py` (AI-LAYER) | Per contact: `render_fallback` **first**; then **one** Gemini call for the whole alert (`GEMINI_LIAISON_MODEL`, forced `send_sms` function calls — one per contact, no follow-up turn; 3s deadline; circuit breaker); each draft checked by the field-presence validator; then `POST /api/alerts/{id}/dispatch` with `used_fallback_template`. No call at all when the circuit is open, there's no key, or no contact is left to notify. Handles LLM failure itself; may raise only if the backend is unreachable. |
| `review_alert(alert_event_id: str) -> str \| None` | `agents/review_agent.py` (AI-LAYER) | Fetch context via internal API, single completion, `PUT /api/internal/alerts/{id}/summary`. |
| `route(alert_record: dict, routing_rules: list[dict], context: dict) -> dict` | `admin_backend/services/routing_engine.py` (ADMIN) | Pure. `context = {"now": datetime, "operators": [{"id", "email", "active_assignments"}]}`. Returns `{"action": "assign"\|"escalate"\|"none", "operator_id"?, "rule_id"?, "reason"}`. |
| `record_audit(conn, actor_id, action, target_type, target_id, details) -> None` | `admin_backend/services/audit_service.py` (ADMIN) | Same transaction as the write it records. |
| `parse_packet(raw) -> (header, ciphertext)`, `open_packet(ciphertext, backend_private_key) -> (payload_bytes, signature)`, `read_payload(payload_bytes) -> dict` | `user_backend/services/beacon.py` (DETECTION) | Pure. Raise `PacketError` on anything malformed or undecryptable. |
| `check_beacon_packet(header, payload, payload_bytes, signature, device, now, seen_before) -> {"accept", "reason"}` | same | Pure. `device` = `{"user_id", "public_key": bytes}` or `None`. Checks in order: unknown_device, device_mismatch, bad_signature, header_mismatch, hop_limit, expired, replay. Rate limiting is applied by the route after `ok`. |
| `beacon_signals(payload)`, `payload_location(payload)`, `coarse_relay_path(hops)` | same | Pure. Signals map `r` to `codeword_used` / `manual_trigger`; bad coordinates become `(None, None)`; relay coordinates rounded to 2 decimals. |
| `alert_trigger.is_beacon(alert) -> bool`; `handle_trigger(..., is_test=False)` | `user_backend/services/alert_trigger.py` (DETECTION) | Beacon alerts skip the Liaison and Review agents; beacon test alerts are published and use the `[TEST] Beacon Link demo` template. |

`TEST_ALERT_TEMPLATE = "[TEST] This is a test alert from {user_name}'s SilentSignal app. No action needed."`
— hard-coded in `user_backend/routes/dispatch.py` **and** `mcp_server/mcp_server.py`.

---

## 4. Redis Keys (user Redis)

| Key | Value | Writer → Reader |
|---|---|---|
| `ss:protection:{user_id}` | JSON `{"started_at": iso}` (no TTL) | DETECTION → USER-BACKEND (`/api/status`) |
| `ss:pending_alert:{user_id}` | JSON `{"alert_event_id", "dispatch_at"}`, `EX cancel_window + 60` | DETECTION → USER-BACKEND |
| `ss:active_alert:{user_id}` | alert_event_id, `EX 3600`; set after dispatch, deleted on resolve | DETECTION → USER-BACKEND |
| `ss:baseline:{user_id}` | JSON `compute_baseline()` result, `EX 7200`; set on session start with a calibration, deleted on session stop | DETECTION |
| `ss:llm_circuit:*` | circuit-breaker state | AI-LAYER |
| `ss:beacon_rate:{device_id}` | accepted-packet counter, `INCR`, `EX 60` on first increment | DETECTION (`routes/beacon.py`) |

---

## 5. Alert Queue (Redis Stream) — producer DETECTION, consumer ADMIN

Stream `ALERT_QUEUE_STREAM` (`silentsignal:alert_events`) on `ALERT_QUEUE_URL`. `XADD` fields (all strings):

| Field | Value |
|---|---|
| `event_type` | `triggered` \| `resolved` |
| `alert_event_id`, `user_id` | UUID |
| `triggered_at` | ISO 8601 |
| `confidence_breakdown` | JSON string |
| `location_lat`, `location_lng` | number as string, or `""` |
| `resolution`, `resolution_method`, `resolved_at` | `""` for `triggered` |
| `is_test` | `"true"` \| `"false"` |
| `published_at` | ISO 8601 |

Consumer: group `admin-backend` (create with `MKSTREAM`, id `0`), `XREADGROUP`, upsert keyed on
`source_alert_event_id` (`triggered` → `INSERT … ON CONFLICT DO NOTHING`; `resolved` → upsert resolution/resolved_at),
`XACK` only after commit. Redelivering the same message must not create a duplicate. Also reclaim stale pending messages.

---

## 6. Admin REST API (owner: AGENT-ADMIN-BACKEND), port 8001

Role order: `super_admin` > `admin` > `operator`. JWT HS256 with `ADMIN_JWT_SECRET`, claims `sub`, `role`, `exp`. 401 unauthenticated, 403 insufficient role.

**AdminAlert** `{id, source_alert_event_id, user_id, triggered_at, confidence_breakdown, location_lat, location_lng, status, assigned_operator_id, assigned_operator_email, received_at, resolution, resolved_at, is_test, severity}` (`severity` derived: `high` | `medium` | `low`).

| Method | Path | Min role | Notes |
|---|---|---|---|
| POST | `/admin/auth/login` | — | `{email, password}` → `{access_token, token_type, admin:{id,email,role}}`; 401 |
| GET | `/admin/auth/me` | operator | |
| GET / POST | `/admin/accounts` | super_admin | POST `{email, password, role}` → audit `create_admin_account` |
| GET | `/admin/operators` | admin | `[{id, email, active_assignments}]` — operator picker for `/assign` (read-only, no audit) |
| GET | `/admin/alerts` | operator | `?status=&limit=50&include_test=false` → `[AdminAlert]` newest first |
| GET | `/admin/alerts/{id}` | operator | AdminAlert + `audit: [...]` for that record |
| PATCH | `/admin/alerts/{id}/acknowledge` | operator | → audit `acknowledge_alert`; assigns caller if unassigned |
| PATCH | `/admin/alerts/{id}/status` | admin | `{status}`; validated transitions → audit `update_alert_status` |
| PATCH | `/admin/alerts/{id}/assign` | admin | `{operator_id}` → audit `assign_alert` |
| GET | `/admin/routing-rules` | operator | |
| POST / PUT / DELETE | `/admin/routing-rules[/{id}]` | admin | → audit `create_/update_/delete_routing_rule` |
| GET | `/admin/analytics/daily` | operator | `?days=30` → rows of `analytics_daily_rollup` |
| POST | `/admin/analytics/rollup` | admin | `{day?}` → runs rollup now → audit `run_analytics_rollup` |
| GET | `/admin/audit` | admin | `?limit=100&target_type=&target_id=` |
| GET | `/health`, `/health/postgres`, `/health/redis`, `/health/queue`, `/health/twilio` | — | `{status: "healthy"\|"unhealthy"\|"unconfigured", checked_at, detail}`; `/health` aggregates `{status, components}` |

Status transitions: `new → assigned|acknowledged|escalated|closed`; `assigned → acknowledged|escalated|closed`;
`acknowledged → escalated|closed`; `escalated → acknowledged|closed`; `closed →` (terminal).
Automated actions (routing engine, consumer) audit with the `system@silentsignal.internal` account as actor.

---

## 7. Agents Service (owner: AGENT-AI-LAYER) — **GAP-FILL**, port 8002

The mobile app needs HTTP access to the Onboarding Agent. `agents/server.py` (FastAPI):

| Method | Path | Auth | Request → Response |
|---|---|---|---|
| POST | `/agents/onboarding/chat` | user bearer token (forwarded to backend as that user) | `{messages: [{role, content}]}` → `{reply, messages}` |

---

## 8. Frontends (owner: AGENT-FRONTEND)

| App | Path | Stack | Talks to |
|---|---|---|---|
| User web | `frontend/web-user` | Next.js + React + TypeScript, port 5173, `NEXT_PUBLIC_API_URL` (default `http://localhost:8000`) | §2.1 auth, contacts, config, alerts, status (M5/M6/M8); `/beacon` (Beacon Link demo and replay) uses §2.4 |
| Admin web | `frontend/web-admin` | Next.js + React + TypeScript, port 5174, `NEXT_PUBLIC_ADMIN_API_URL` (default `http://localhost:8001`) | §6 |
| Mobile | `frontend/mobile` | Expo (TypeScript), runs in Expo Go and in the browser (`npx expo start --web`, 8081), `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_AGENTS_URL` | §2.1 auth/config/status, §2.2 detection + resolve, §7 agents |

Collision checks are **never** re-implemented client-side — show the API's `detail` string.

---

## 9. File Ownership (build-time)

| Paths | Owner |
|---|---|
| `docker-compose.yml`, `.env*`, `requirements.txt`, `pytest.ini`, `*/config.py`, `user_backend/db/`, `admin_backend/db/`, `scripts/verify_stores.py`, `CONTRACTS.md` | Orchestrator (AGENT-FOUNDATIONS) |
| `user_backend/main.py`, `user_backend/auth.py`, `user_backend/repo.py`, `user_backend/routes/{auth,contacts,config,alerts,status,internal}.py`, `user_backend/services/collision_check.py`, `tests/user_backend/` | AGENT-USER-BACKEND |
| `user_backend/services/{fusion_engine,audio_features,phrase_match,sms_dispatch,alert_queue_producer,alert_trigger}.py`, `user_backend/routes/{detection,dispatch}.py`, `fixtures/fusion_engine_cases.json`, `scripts/throwaway_consumer.py`, `tests/detection/` (+ registering its two routers in `user_backend/main.py`), Beacon Link: `user_backend/services/beacon.py`, `user_backend/routes/beacon.py`, `fixtures/beacon_vectors.json`, `scripts/gen_beacon_key.py`, `tests/beacon/` | AGENT-DETECTION |
| `agents/`, `tests/agents/` | AGENT-AI-LAYER |
| `mcp_server/`, `tests/mcp_server/` | AGENT-MCP |
| `admin_backend/` (except `db/`, `config.py`), `fixtures/routing_engine_cases.json`, `tests/admin_backend/` | AGENT-ADMIN-BACKEND |
| `frontend/` | AGENT-FRONTEND |
