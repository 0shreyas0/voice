# Beacon Link Design

Date: 2026-09-28
Status: approved in chat, pending written-spec review
Priority: before Trip Guard (`2026-09-28-trip-guard-design.md`)

## Goal

A user deep inside a subway station has no signal and is being followed. An alert fires on the phone. The phone broadcasts an encrypted SOS over Bluetooth LE. Nearby SilentSignal phones relay it hop by hop until one with internet uploads it. The backend decrypts, verifies and feeds it into the existing alert pipeline, and the user's verified circle gets the SMS.

This is a hackathon project. The web visualization is the demo centrepiece and must look excellent. The phone relay must also genuinely work.

## Decisions made in chat

| Topic | Decision |
|---|---|
| Crypto | libsodium sealed box (X25519 + XSalsa20-Poly1305), not XChaCha20 |
| Final node label | "Your circle", never "112": the system does not contact emergency services |
| Colors | Locked Mellow Stealth tokens only. SOS source = slate `anchor`, relays and link = teal `accent`, in transit = cobalt `route`, delivered = emerald `live`. No coral or amber |
| Web view | Simulated demo scene plus replay of real deliveries |
| Phase order | Visualization moves ahead of BLE (see Phases) |
| Demo alerts | Simulated demo sends a real signed packet marked test. It creates an `is_test` alert, sends a `[TEST]` SMS to verified contacts, and **is published to the admin queue** (logged exception to "test alerts are never published") |
| Safety net | Phase 0 dependency graph plus full test runs after every phase |

## Rules this design keeps

- R1/R4: `fuse()` stays the only thing that fires. Beacon packets carry the phone's trigger reason, which maps onto the existing `codeword_used` / `manual_trigger` signals. `fuse()` itself is unchanged.
- R2: all writes go through `repo.py` behind REST endpoints.
- No LLM anywhere in this path.
- Dispatch only to OTP-verified contacts. This depends on the verified-contact fix in the Trip Guard spec, which is pulled forward into Phase 2 here.

## Phases

Each phase ends with its tests passing, the dependency impact check done, and a summary to the user before the next starts.

| Phase | Content |
|---|---|
| 0 | Dependency graph script and doc |
| 1 | Packet format and crypto (TS + Python, cross-language test vectors) |
| 2 | Backend endpoints, tables, pure decision function, verified-contact fix |
| 3 | Web visualization (web-user) and admin chain view |
| 4 | Mobile BLE relay, Android foreground service, app screens A/B/C, mobile simulate mode |
| 5 | Verification, 3-phone checklist, PROGRESS.md |

## Phase 0: Dependency graph

`scripts/dep_graph.py` writes `docs/dependency-graph.md`.

- **Nodes:** every Python module under `user_backend`, `admin_backend`, `agents`, `mcp_server`, `scripts`, and every TS/TSX module under `frontend/*/src`. Numbered from 1 in a stable order (sorted path), shown as a `id  module` table.
- **Import edges:** from Python AST imports and TS `import`/`export ... from` statements (relative and `@/` alias). Printed as `u v`, meaning u depends on v.
- **Contract edges:** read from `docs/contract-edges.txt`, a hand-kept file of `u_path v_path TAG note` lines. Tags: `R` REST call, `Q` queue, `K` Redis key, `P` packet format, `F` fixture file. Shown in the edge list with their tag.
- **Adjacency list:** each node with the nodes it depends on.
- **Package adjacency matrix:** about 15 package-level nodes, `1` where any file in the row package depends on the column package.
- **Mermaid diagram** of the package graph.
- **Impact query:** `python scripts/dep_graph.py --impact <id|path>` does a BFS over reversed edges and prints every dependent node plus the test folders that cover them (mapping kept in the script).
- Re-run at the start and end of every phase. Before editing any shared module, run its impact query and include the covering tests in that phase's test run.

## Phase 1: Packet and crypto

### Wire format (big-endian)

| Field | Bytes | Notes |
|---|---|---|
| version | 1 | `1` |
| type | 1 | `1` = sos, `2` = cancel |
| msg_id | 16 | random |
| created_at | 4 | unix seconds |
| ttl | 1 | max hops, default 6 |
| hop_count | 1 | relays increment; not covered by the signature |
| ciphertext | rest | sealed box |

Header is 24 bytes. Total packet capped at 512 bytes.

### Relay trail (travels next to the packet over BLE, not signed)

The GATT characteristic serves `packet_len (2 bytes) | packet | trail`. Trail = `count (1 byte)` then `count` entries of 12 bytes: `relay_id (4 random bytes, new per relay per day) | seen_at (4, unix seconds) | lat*100 (int16) | lng*100 (int16)`, with `0x7FFF` for an unknown coordinate. Six hops add 73 bytes. Each relay appends its own entry before re-serving. The uploader decodes the trail and sends it as JSON `relay_path` to the backend. The backend treats it as untrusted display data only.

### Plaintext (inside the sealed box)

Compact JSON, UTF-8, then a 64-byte Ed25519 signature appended:

`{"v":1,"t":"sos"|"cancel","mid":<msg_id hex>,"ca":<created_at>,"dev":<device_id>,"uid":<user_id>,"aid":<client alert uuid>,"r":"codeword"|"manual","lat","lng","acc","fix":<unix>,"bat":<0..100>,"test":bool}`

- `mid` and `ca` repeat the header values so a relay cannot alter age or identity without breaking the signature. The backend rejects any mismatch.
- `r` is omitted for cancel packets. Location and battery fields may be null.

### Crypto

- Device key: Ed25519, generated on first launch, private key in `expo-secure-store`.
- Seal: sealed box to the backend's X25519 public key.
- TS: `tweetnacl` for Ed25519 and `nacl.box`, `@noble/hashes` blake2b for the sealed-box nonce. Pure JS, works in Hermes, browser and Node. Lives in a shared folder copied into mobile and web-user the same way Safe Havens is (`src/beacon/packet.ts`, `src/beacon/crypto.ts`).
- Python: PyNaCl (`SealedBox`, `VerifyKey`). Added to `requirements.txt`.

### Tests

- TS unit tests: round trip, size cap, header parse, bad version, truncated packet.
- `fixtures/beacon_vectors.json`: packets produced by the TS code with a fixed test keypair (test keys only, labelled).
- pytest `tests/beacon/test_packet.py`: decrypts every vector, plus tampered ciphertext, tampered header, wrong backend key, wrong device key, header/inner mismatch, expired, replay.

## Phase 2: Backend

### Config

`BEACON_PRIVATE_KEY` (base64 X25519) in `.env`. `scripts/gen_beacon_key.py` prints a new pair. Missing key: beacon endpoints return 503 and the rest of the app is unaffected.

### Tables (schema.sql)

`device_keys`: `id, user_id FK, device_id TEXT, public_key TEXT (base64 Ed25519), created_at, UNIQUE(device_id)`.

`beacon_deliveries`: `id, msg_id TEXT UNIQUE, packet_type, client_alert_id TEXT, user_id FK, alert_event_id FK NULL, device_id, hop_count INT, relay_path JSONB, packet_created_at, received_at`. Index on `(user_id, client_alert_id)`.

`relay_path` = `[{"relay": <anonymous id>, "seen_at": iso, "lat": coarse|null, "lng": coarse|null}]`. Relay ids are random per relay per day, generated on the phone. Coordinates are rounded to 2 decimals (about 1 km) before storage.

### Pure functions (`user_backend/services/beacon.py`)

- `parse_packet(raw: bytes) -> dict` (header only, raises `PacketError`).
- `open_packet(header, ciphertext, backend_private_key) -> (payload_bytes, signature)`.
- `check_beacon_packet(header, payload, signature, device_public_key, now, seen_before: bool, rate_ok: bool) -> {"accept": bool, "reason": str}`. Reasons: `ok`, `unknown_device`, `device_mismatch` (payload `uid` is not the device owner), `bad_signature`, `header_mismatch`, `hop_limit` (hop_count > ttl), `expired` (older than 1800 s or created more than 300 s in the future), `replay`, `rate_limited`. The rate limit is only counted for packets that pass every other check, so duplicate uploads from many relays never use up a sender's quota.
- `beacon_signals(payload) -> dict` maps `r` to `{"codeword_used": True}` or `{"manual_trigger": True}`.

### Endpoints (CONTRACTS §2.4)

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET | `/api/beacon/public-key` | none | `{public_key, version}` |
| POST | `/api/beacon/devices` | user | `{device_id, public_key}` → 201. Re-registering the same device for the same user replaces the key; another user's device_id → 409 |
| POST | `/api/beacon/relay` | any signed-in user | `{packet_b64, relay_path}` → see below |
| GET | `/api/alerts/{id}/beacon` | owner | `[BeaconDelivery]` for the replay view; 404 if not owned |

`/api/beacon/relay` flow:
1. Parse, open, look up the device key, compute `seen_before` (msg_id in `beacon_deliveries`) and `rate_ok` (Redis `ss:beacon_rate:{device_id}`, 10 per minute).
2. `check_beacon_packet`. Rejected → 200 `{accepted: false, reason}` (relays should not retry) except `replay`, which returns 200 `{accepted: true, duplicate: true}` so relays stop broadcasting.
3. `sos`: if a delivery for the same `aid` already produced an alert, record the delivery against it and stop. Otherwise `fuse(beacon_signals(payload), sensitivity)`, add `confidence_breakdown.source = "beacon_link"` and `confidence_breakdown.beacon = {hop_count, relay_path, packet_created_at, received_at}`, then `handle_trigger`, then `resolve(alert_id, "confirmed", "beacon_link")` so dispatch happens now. If `handle_trigger` reports an already pending alert instead, the delivery is attached to that alert and it is confirmed the same way. For `test: true` the alert is created with `is_test = true` and contacts get `[TEST] Beacon Link demo from {user_name}. No action needed.`
4. `cancel`: beacon SOS alerts dispatch immediately, so a cancel cannot un-send one. If no alert exists yet for `aid`, the cancel is recorded and any SOS for that `aid` arriving later creates no alert (reason `cancelled_before_delivery`). If the alert already exists, the response reason is `already_dispatched` so the phone can tell the user honestly.
5. Insert the `beacon_deliveries` row. Respond `{accepted: true, alert_event_id, duplicate: false}`.

Changes to existing code:
- `repo.create_alert_event` already accepts `is_test`. `handle_trigger` gains an optional `is_test` argument passed through.
- `alert_trigger._enqueue_publish` is skipped for test alerts today; test alerts whose breakdown has `source == "beacon_link"` are published, with `is_test = "true"`.
- Verified-contact fix: `_send_fallback_to_remaining` skips `is_verified = false` contacts. Test added.
- No LLM on beacon alerts: when the breakdown has `source == "beacon_link"`, `_dispatch_alert` skips the Liaison agent and `resolve` skips the Review agent. Contacts get the deterministic fallback template, or the `[TEST]` template for test packets (chosen in `_send_fallback_to_remaining`).

### Tests (`tests/beacon/`)

Route tests with TestClient against the dev DB (unique data, no truncation): register device, happy path creates one alert and one delivery, duplicate msg_id, second msg_id same `aid` does not create a second alert, cancel resolves, expired, bad signature, rate limit, missing backend key → 503, test packet produces `is_test` alert and is published. Unit tests for every `check_beacon_packet` reason.

## Phase 3: Web visualization

### web-user: new `Beacon Link` nav item, route `/beacon`

Two tabs: **Live demo (simulated)** and **Real deliveries**.

Scene (SVG, responsive, Framer Motion):
- Cross-section of a station: street level with a cell tower at the top, stairs, concourse, platform at the bottom.
- The sender phone on the platform: slate node with slow concentric pulse rings while broadcasting.
- Helper phones: teal dots that fade in with a spring as they are "discovered", placed with simulated RSSI (closer = stronger). Each shows a small RSSI label.
- Hops: a glowing dotted cobalt line travels node to node along the path, with a lock badge riding on it.
- Uplink: when the packet reaches a phone near the stairs, the tower lights emerald and a final line runs to a "Your circle" node.
- Header chip: "No network, Beacon Link active" while broadcasting, then "Delivered".
- Timeline under the scene: Broadcasting → Relayed (hop count) → Reached internet → Delivered to your circle. Steps animate in with timestamps.
- "What a relay sees" toggle: relay nodes show the real ciphertext bytes as hex beside a note that only SilentSignal's server can open it.
- "I'm safe" button: during the demo it sends a cancel packet through the same animated path.
- Controls: helper count (3 to 8), speed (1x, 2x), replay.
- A persistent "Simulated relay" label on the scene.

Real ending: the demo builds a genuine test packet in the browser (ephemeral Ed25519 key registered as a demo device for the signed-in user, sealed to the real backend key), animates the simulated hops, then POSTs it to `/api/beacon/relay`. The timeline's last step shows the returned alert id and SMS delivery status. The label reads "Simulated relay, real delivery".

Real deliveries tab: lists the user's alerts that have beacon deliveries and replays the same scene with the stored hop count, relay path and timings.

Alert detail page (`/alerts/[id]`): if `confidence_breakdown.source == "beacon_link"`, show the chain component.

Reduced motion: no travelling animations; nodes and steps appear in place with fades only.

### web-admin: alert detail

If `confidence_breakdown.source == "beacon_link"`: a horizontal chain Sender → Relay 1..n → Uploader → Backend, with hop count and the time between hops, animated left to right once.

### Tests

Pure scene logic (`beaconSim.ts`: node placement, path choice, timings) unit-tested. `next build` clean for both apps. Headless-browser check of `/beacon` completing a run against a live backend.

## Phase 4: Mobile BLE (Android first)

- Expo development build required (not Expo Go). Config plugin entries in `app.json`, build steps documented in `frontend/mobile/README.md`.
- Central role: `react-native-ble-plx`.
- Peripheral role (advertising + GATT server): evaluate maintained libraries at the start of the phase. If none fits cleanly, a small Expo native module in Kotlin (`modules/beacon-peripheral`). No paid SDKs; ask first if one seems needed.
- Advertising: SilentSignal service UUID plus the first 4 bytes of `blake2b(msg_id)` as service data. The full packet is served from one read-only GATT characteristic.
- Relay logic (`src/beacon/relay.ts`, pure, tested): seen-set with expiry, increment `hop_count`, drop at ttl, drop older than 30 min, relay rate limit, upload queue with exponential backoff, anonymous daily relay id.
- Trigger: the existing `offline_trigger` countdown in `detection/loop.ts` expiring without a cancel starts broadcasting (reason `codeword`). Press and hold to notify while the backend is unreachable starts broadcasting at once (reason `manual`). Broadcasting stops when the backend confirms delivery (phone back online, `GET /api/status` shows the alert) or the user taps "I'm safe", which broadcasts a cancel packet.
- Android 12+ permissions: `BLUETOOTH_SCAN`, `BLUETOOTH_ADVERTISE`, `BLUETOOTH_CONNECT`, location where required, each with a short explainer screen.
- Foreground service with the notification "SilentSignal Beacon Link active". Relay mode is opt-in in Setup.
- Screens: A sender live view (same scene language, Reanimated + react-native-svg), B helper card ("You helped relay an encrypted emergency signal. You can't see who sent it or what it says."), C settings toggle with battery note and stats (packets relayed, last relay time).
- Developer setting: "Simulate Beacon Link", clearly labelled, ends with a real test packet like the web demo.
- iOS: not blocked on. Limits recorded in PROGRESS.md.

## Phase 5: Verification

- `pytest -q`, mobile `npm test` + `tsc`, both web `next build`, dependency graph re-run.
- `docs/beacon-link-3-phone-test.md`: A airplane mode with Bluetooth on, B relay offline, C relay online. Checks delivery, dedup, hop count 2, cancel.
- PROGRESS.md and TODO.md: phases done, known limits (iOS background, BLE range 10 to 30 m underground, needs nearby users with relay on, public test keys never used in production).

## Out of scope

Key rotation, relay reputation, multi-packet location updates during one alert, iOS background relay, mesh routing smarter than flood-with-dedup.
