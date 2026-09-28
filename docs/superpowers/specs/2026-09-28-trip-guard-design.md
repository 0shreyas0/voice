# Trip Guard (MVP) Design

Date: 2026-09-28
Status: approved in chat, pending written-spec review

## Goal

When a user starts a trip, predict where coverage will drop along the route and stretch the heartbeat timeout over those stretches. Expected dead zones (tunnels, underpasses) must not cause false alarms. Silence that no dead zone explains must start the normal alert pipeline.

## Decisions made in chat

| Topic | Decision |
|---|---|
| Alert path | Overdue trips fire through `fuse()` via a new `trip_silence_overdue` signal, like `manual_trigger` (R1/R4 hold) |
| Verified contacts | Fix the existing gap: the fallback SMS path skips unverified contacts |
| Checker | One daemon polling thread, exactly-once via a conditional `UPDATE` on the trip row |
| Offline detection on mobile | A failed request (`ApiError` status 0) means offline; no NetInfo dependency |
| Destination search | Nominatim (public OSM, no key) on the phone; backend takes coordinates |
| Ordering | Trip Guard ships before Beacon Link |

## Existing code this builds on

- No heartbeat endpoint or periodic worker exists. Background work today is `threading.Timer` plus Redis claims in `services/alert_trigger.py`.
- Schema changes are appended to the idempotent `user_backend/db/schema.sql`.
- All user-side SQL lives in `user_backend/repo.py`.
- Mobile already has `expo-location`, AsyncStorage, and a WebView/Leaflet map in `plugins/safe_havens/`.

## Backend

### Table `trips` (schema.sql)

| Column | Type | Notes |
|---|---|---|
| id | UUID PK | `gen_random_uuid()` |
| user_id | UUID FK users | |
| origin_lat, origin_lng | DOUBLE PRECISION NOT NULL | |
| destination_lat, destination_lng | DOUBLE PRECISION NOT NULL | |
| destination_label | TEXT | |
| route_points | JSONB NOT NULL | `[{"lat", "lng", "t"}]`, `t` = seconds from start |
| silence_windows | JSONB NOT NULL | output of `compute_silence_windows`, ISO timestamps |
| planned_start | TIMESTAMPTZ NOT NULL | the moment the trip was created |
| eta | TIMESTAMPTZ NOT NULL | `planned_start + route duration` |
| last_heartbeat_at | TIMESTAMPTZ NOT NULL | starts at `planned_start` |
| last_lat, last_lng | DOUBLE PRECISION | from the latest heartbeat |
| status | TEXT CHECK in (`active`, `completed`, `alerted`, `cancelled`) | default `active` |
| alert_event_id | UUID FK alert_events | set when alerted |
| created_at | TIMESTAMPTZ | default `now()` |

Indexes: `(user_id, created_at DESC)` and a partial index on `status = 'active'`.

### Pure functions (`user_backend/services/trip_guard.py`)

No I/O, no clock reads, no LLM. Times are timezone-aware datetimes passed in by the caller.

`compute_silence_windows(route_points, dead_zones, start_time, buffer_seconds=60) -> list[dict]`
- For each zone, find route points within `radius_m` of the zone center (haversine).
- Skip zones with no point inside.
- `t_enter` = first such point's `t`, `t_exit` = last.
- Window `start = start_time + t_enter - buffer`, `end = max(start_time + t_exit, start_time + t_enter + expected_outage_seconds) + buffer`.
- Returns `[{"zone_id", "start", "end"}]` sorted by `start`.

`evaluate_trip_silence(now, last_heartbeat_at, silence_windows, base_timeout_seconds=90) -> str`
- `deadline = last_heartbeat_at + base`.
- Walk windows sorted by start; any window whose `end` is after `last_heartbeat_at` and whose `start` is at or before the current `deadline` sets `deadline = max(deadline, window.end)`. Back-to-back zones chain.
- Returns `ok` if `now <= last_heartbeat_at + base`, `expected_dead_zone` if `now <= deadline`, else `overdue`.

`position_at(route_points, elapsed_seconds) -> {"lat", "lng"}`
- Linear interpolation between the two points around `elapsed_seconds`; clamps to the first and last point.

### Fusion engine

`fuse()` gains `trip_silence_overdue: bool`. It forces a trigger with `reason: "trip_silence_overdue"` and indicator `trip_silence`, after codeword and manual. Two new cases in `fixtures/fusion_engine_cases.json`. Nothing else in `fuse()` changes.

### Route provider (`user_backend/services/route_provider.py`)

- `RouteProvider` protocol: `route(origin, destination) -> {"points": [{"lat", "lng", "t"}], "duration_seconds"}`.
- `OsrmRouteProvider`: `https://router.project-osrm.org/route/v1/driving/...?overview=full&geometries=geojson&annotations=duration`, httpx, 10 s timeout. Cumulative per-segment durations become `t`. Points thinned to about one every 100 m, always keeping the first and last.
- `get_route_provider()` returns the OSRM provider; tests override it with a FastAPI dependency override.
- Any provider error raises `RouteUnavailable`; the endpoint returns 502 and stores nothing.

### Dead zones fixture (`fixtures/dead_zones.json`)

`{"_note": "DEMO SEED DATA ...", "zones": [{"id", "name", "lat", "lng", "radius_m", "expected_outage_seconds"}]}` with 6 hand-placed Mumbai tunnels and underpasses. Coordinates are approximate and labelled as such.

### Checker (`user_backend/services/trip_checker.py`)

- `check_trips_once(now)`: load active trips, run `evaluate_trip_silence`. On `overdue`, `repo.mark_trip_alerted(trip_id)` runs `UPDATE ... SET status='alerted' WHERE id=%s AND status='active' RETURNING *`. Only the process that gets a row back continues:
  - `result = fuse({"trip_silence_overdue": True}, sensitivity)`
  - add `trip_id`, `last_heartbeat_at`, `predicted_lat`, `predicted_lng` to `result["confidence_breakdown"]`
  - `alert_trigger.handle_trigger(user_id, result, (last_lat, last_lng))` (falls back to origin when no heartbeat location)
  - store the returned alert id (or the existing pending id) on the trip
  - if anything above raises, set the trip back to `active` so the next tick retries
- `start_checker()`: daemon thread, loops every `TRIP_CHECK_INTERVAL_SECONDS` (default 15), never raises. Registered as a startup handler in `main.py`. Disabled with `TRIP_CHECKER_ENABLED=false` (tests drive `check_trips_once` directly).

### Endpoints (`user_backend/routes/trips.py`, CONTRACTS §2.3)

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `/api/trips` | `{origin_lat, origin_lng, destination_lat, destination_lng, destination_label?}` | 201 Trip. 409 if the user already has an active trip. 502 if routing fails |
| POST | `/api/trips/{id}/heartbeat` | `{lat, lng, recorded_at}` | 200 Trip. `last_heartbeat_at = max(current, recorded_at)`. 422 if `recorded_at` is more than 60 s in the future. 409 if the trip is not active |
| POST | `/api/trips/{id}/end` | none | 200 Trip with status `completed`. 409 if not active |
| GET | `/api/trips/{id}` | none | 200 Trip |

Trip = the row fields plus `silence_status` (`ok` / `expected_dead_zone` / `overdue`, computed at request time for active trips, `null` otherwise) and `dead_zones` (the fixture zones the route passes through, for the map). 404 for missing or not-owned trips.

### Verified-contact fix

`alert_trigger._send_fallback_to_remaining` skips contacts with `is_verified` false. New test in `tests/detection`.

## Mobile (`frontend/mobile`)

- `api/client.ts`: `startTrip`, `tripHeartbeat`, `endTrip`, `getTrip` and a `Trip` type.
- `trip/heartbeatQueue.ts` (pure TS, tested): holds unsent heartbeats, flushes oldest first, stops at the first failure, keeps original timestamps. Persisted through AsyncStorage by a thin wrapper.
- `trip/geocode.ts`: Nominatim search, 5 results, 10 s timeout.
- `screens/TripScreen.tsx` on a new "Trip" tab:
  - Idle: destination search, route preview map with dead zones as circles, Start Trip.
  - Active: map, status chip (`On route` / `In expected dead zone` / `Alerted`), End Trip.
  - A 30 s interval while the screen is mounted and the app is in the foreground reads location, queues a heartbeat, flushes the queue, and refreshes the trip status.
- Map: a Trip variant of the Safe Havens WebView/Leaflet page that draws a polyline and circles.
- Existing tokens and UI components only; no new colors.

## Tests

- `tests/trip_guard/test_silence_windows.py`: no zones, one zone, zone not on route, buffer applied, outage longer than traversal.
- `tests/trip_guard/test_evaluate_silence.py`: within base, inside a window, just past a window, chained windows, heartbeat resumes after a window.
- `tests/trip_guard/test_position_at.py`.
- `tests/trip_guard/test_trip_routes.py`: fake provider, create / heartbeat / out-of-order heartbeat / end / ownership / 502.
- `tests/trip_guard/test_trip_checker.py`: overdue trip alerts once, dead-zone trip does not, second tick does not re-alert.
- Fusion fixtures + the verified-contact test.
- Mobile: `heartbeatQueue.test.ts`.

## Out of scope (logged in PROGRESS.md)

Live ETA updates, crowd-learned dead zones, route deviation alerts, background heartbeat on Android, a real coverage data source, auto-cancel when late heartbeats arrive after an alert.
