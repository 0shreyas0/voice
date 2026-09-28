# Beacon Link Plan 3: Real Bluetooth Relay on Android

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a phone with no network broadcast an encrypted SOS over Bluetooth LE, let nearby SilentSignal phones (or a laptop) read and relay it, and upload it from the first device with internet, using the backend from Plan 1.

**Architecture:** A small Expo native module in Kotlin (`frontend/mobile/modules/beacon-link`) owns all Bluetooth I/O inside an Android foreground service: it advertises a 4-byte packet hash in service data, serves the full envelope from one read-only GATT characteristic, scans for other SilentSignal phones, and reads their envelopes. Every decision (dedup, hop limit, age, rate limit, relay trail, upload queue with backoff) is pure TypeScript in `src/beacon/relay.ts` and a testable controller `src/beacon/beaconLink.ts`. A Python `bleak` script turns a laptop into an online relay so the full path can be proven with one phone.

**Tech Stack:** Expo SDK 57 / React Native 0.86, Expo Modules API (Kotlin), Android BLE APIs (API 26+), EAS Build (cloud), tweetnacl + @noble/hashes, expo-secure-store, expo-crypto, expo-build-properties, node:test via tsx, Python 3.12 + bleak + httpx, pytest.

**Spec:** `docs/superpowers/specs/2026-09-28-beacon-link-design.md` (Phase 4). Plans 1 and 2 are done and merged.

Paths are relative to the repo root `idh-proj/voice/`. Branch `feature/beacon-link-ble`.

## Decisions carried in from chat

- No off-the-shelf library covers advertising + GATT server + background operation on Expo 57 cleanly, so the spec's fallback applies: one Kotlin Expo module. No paid SDKs.
- The user has one Android phone and uses EAS cloud builds. A laptop running `scripts/beacon_laptop_relay.py` is the second Bluetooth device for the real test. Longer chains are shown by the simulate mode in Plan 4.
- Screens A/B/C and the mobile simulate mode are Plan 4. This plan ships a minimal status line and a relay-mode toggle so the relay can be exercised.

## Global Constraints

- No LLM anywhere. The phone never decides whether an alert is real; the backend's `fuse()` does (Plan 1).
- Packet format is Plan 1's (24-byte header, sealed box, max 512 bytes). Envelope on the air: `packet_len (uint16 BE) | packet | count (uint8) | count × 12-byte trail entries` where an entry is `relay_id (4 bytes) | seen_at (uint32 BE unix s) | lat×100 (int16 BE) | lng×100 (int16 BE)` and `0x7FFF` means unknown.
- Service UUID `5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1`; packet characteristic UUID `5e1e0001-5157-4c2b-9c1a-6b3e6e0a51a1`. Advertising carries only 128-bit service data: that UUID + 4 bytes. `00000000` = presence (a relay with nothing to serve). A real packet hash is never `00000000`.
- Relay rules: drop if msg_id already seen, `hop_count >= ttl`, older than 1800 s or more than 300 s in the future, or more than 6 relays in the last 60 s. Relay coordinates are rounded to 2 decimals before being put in the trail.
- Uploads retry with backoff 2, 4, 8, 16, 32, then 60 s.
- Android permissions: BLUETOOTH_SCAN, BLUETOOTH_ADVERTISE, BLUETOOTH_CONNECT (Android 12+), ACCESS_FINE_LOCATION (Android 11 and lower), POST_NOTIFICATIONS, FOREGROUND_SERVICE_CONNECTED_DEVICE.
- Foreground notification title exactly "SilentSignal Beacon Link active". Relay mode is opt-in and off by default.
- Device signing key lives in `expo-secure-store`, never AsyncStorage on native.
- Do not add code comments. No em dashes or middots in UI strings or docs. Colors only from existing tokens.
- Use `npx expo install` for mobile dependencies (AGENTS.md). Read the Expo v57 docs before writing native module or config code (`https://docs.expo.dev/versions/v57.0.0/` and `https://docs.expo.dev/modules/`).
- Do not `git commit` unless the user asks.

## Review Focus

1. The phone relays its own SOS back to itself after reading it from a relay: it must be ignored (own msg id). Test in Task 3 (`ignores its own SOS when a relay serves it back`).
2. The online relay's upload fails with a network error halfway: the packet is queued AND still relayed, and the queue retries later. Test in Task 3 (`queues and relays when the upload cannot reach the server`).
3. An envelope with a corrupt trail or truncated packet from a buggy phone: dropped with a reason, never crashes the relay. Test in Task 1 (`rejects truncated and inconsistent envelopes`) and Task 3 (`drops garbage envelopes`).
4. The user triggers an SOS before the app has ever been online (no cached backend key or device key): a clear error, not a silent failure. Test in Task 3 (`refuses to start an SOS before setup`).
5. A relay is flooded with distinct packets: at most 6 relays per minute. Test in Task 2 (`rate limits relaying`) and Task 3.

---

### Task 0: Baseline

- [ ] Run in `frontend/mobile`: `npm test` (expect 90 pass) and `npm run typecheck` (clean). Run `.venv/Scripts/python -m pytest tests/tools tests/beacon -q` from the repo root with Docker up (expect pass).

---

### Task 1: Envelope, trail and packet hash (pure TS) plus cross-language vectors

**Files:**
- Create: `frontend/mobile/src/beacon/envelope.ts`
- Test: `frontend/mobile/src/beacon/envelope.test.ts`
- Modify: `frontend/mobile/src/beacon/testVectors.ts` (add `buildEnvelopeVectors`)
- Modify: `frontend/mobile/scripts/gen-beacon-vectors.ts` (also write `fixtures/beacon_envelope_vectors.json`)
- Create (generated): `fixtures/beacon_envelope_vectors.json`
- Modify: `frontend/mobile/src/beacon/vectors.test.ts` (check the new file too)

**Interfaces:**
- Produces: `TRAIL_ENTRY_BYTES = 12`, `UNKNOWN_COORD = 0x7fff`, `PRESENCE_HASH = '00000000'`, `interface TrailHop { relayId: string; seenAt: number; lat: number | null; lng: number | null }`, `encodeEnvelope(packet: Uint8Array, trail: TrailHop[]): Uint8Array`, `decodeEnvelope(bytes: Uint8Array): { packet: Uint8Array; trail: TrailHop[] }` (throws `PacketError`), `msgHash(msgId: Uint8Array): string` (8 hex chars, never `00000000`), `fromHex(hex: string): Uint8Array`.
- `buildEnvelopeVectors()` returns `{ _note, vectors: [{ name, envelope_b64, packet_b64, trail: TrailHop[] }] }`.

- [ ] **Step 1: Failing tests** `frontend/mobile/src/beacon/envelope.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESENCE_HASH, decodeEnvelope, encodeEnvelope, fromHex, msgHash, type TrailHop } from './envelope';
import { PacketError, toHex } from './packet';

const packet = new Uint8Array(40).map((_, i) => i);
const trail: TrailHop[] = [
  { relayId: 'a1b2c3d4', seenAt: 1790000010, lat: 18.94, lng: 72.84 },
  { relayId: '0000ffff', seenAt: 1790000020, lat: null, lng: null },
];

describe('beacon envelope', () => {
  it('round-trips packet and trail', () => {
    const bytes = encodeEnvelope(packet, trail);
    assert.equal(bytes.length, 2 + 40 + 1 + 24);
    const out = decodeEnvelope(bytes);
    assert.deepEqual(out.packet, packet);
    assert.deepEqual(out.trail, trail);
  });

  it('uses the fixed wire layout', () => {
    const bytes = encodeEnvelope(packet, trail.slice(0, 1));
    assert.equal(toHex(bytes.slice(0, 2)), '0028');
    assert.equal(bytes[42], 1);
    assert.equal(toHex(bytes.slice(43, 47)), 'a1b2c3d4');
    assert.equal(toHex(bytes.slice(51, 53)), '0766');
    assert.equal(toHex(bytes.slice(53, 55)), '1c74');
  });

  it('encodes an empty trail', () => {
    const out = decodeEnvelope(encodeEnvelope(packet, []));
    assert.deepEqual(out.trail, []);
  });

  it('clamps and rounds coordinates', () => {
    const out = decodeEnvelope(encodeEnvelope(packet, [{ relayId: '01020304', seenAt: 1, lat: -89.987, lng: 179.996 }]));
    assert.deepEqual([out.trail[0].lat, out.trail[0].lng], [-89.99, 180]);
  });

  it('rejects truncated and inconsistent envelopes', () => {
    const good = encodeEnvelope(packet, trail);
    assert.throws(() => decodeEnvelope(good.slice(0, 2)), PacketError);
    assert.throws(() => decodeEnvelope(good.slice(0, good.length - 1)), PacketError);
    const extra = new Uint8Array(good.length + 1);
    extra.set(good);
    assert.throws(() => decodeEnvelope(extra), PacketError);
    assert.throws(() => encodeEnvelope(packet, [{ relayId: 'xyz', seenAt: 1, lat: null, lng: null }]), PacketError);
  });

  it('hashes msg ids to 4 bytes and never to the presence value', () => {
    const h = msgHash(new Uint8Array(16).fill(7));
    assert.match(h, /^[0-9a-f]{8}$/);
    assert.equal(h, msgHash(new Uint8Array(16).fill(7)));
    assert.notEqual(h, PRESENCE_HASH);
    assert.deepEqual(fromHex('0aff'), new Uint8Array([10, 255]));
  });
});
```

- [ ] **Step 2: Run to verify failure.** In `frontend/mobile`: `npx tsx --test src/beacon/envelope.test.ts` → FAIL, module not found.

- [ ] **Step 3: `frontend/mobile/src/beacon/envelope.ts`:**

```ts
import { blake2b } from '@noble/hashes/blake2.js';
import { PacketError, toHex } from './packet';

export const TRAIL_ENTRY_BYTES = 12;
export const UNKNOWN_COORD = 0x7fff;
export const PRESENCE_HASH = '00000000';

export interface TrailHop {
  relayId: string;
  seenAt: number;
  lat: number | null;
  lng: number | null;
}

export function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new PacketError('invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function toCoord(value: number | null): number {
  if (value === null || !Number.isFinite(value)) return UNKNOWN_COORD;
  return Math.max(-32767, Math.min(32766, Math.round(value * 100)));
}

function fromCoord(raw: number): number | null {
  return raw === UNKNOWN_COORD ? null : raw / 100;
}

export function encodeEnvelope(packet: Uint8Array, trail: TrailHop[]): Uint8Array {
  if (packet.length > 0xffff) throw new PacketError('packet too large');
  if (trail.length > 255) throw new PacketError('trail too long');
  const out = new Uint8Array(2 + packet.length + 1 + trail.length * TRAIL_ENTRY_BYTES);
  const view = new DataView(out.buffer);
  view.setUint16(0, packet.length, false);
  out.set(packet, 2);
  let at = 2 + packet.length;
  out[at] = trail.length;
  at += 1;
  for (const hop of trail) {
    const relay = fromHex(hop.relayId);
    if (relay.length !== 4) throw new PacketError('relay id must be 4 bytes');
    out.set(relay, at);
    view.setUint32(at + 4, hop.seenAt >>> 0, false);
    view.setInt16(at + 8, toCoord(hop.lat), false);
    view.setInt16(at + 10, toCoord(hop.lng), false);
    at += TRAIL_ENTRY_BYTES;
  }
  return out;
}

export function decodeEnvelope(bytes: Uint8Array): { packet: Uint8Array; trail: TrailHop[] } {
  if (bytes.length < 3) throw new PacketError('truncated envelope');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packetLength = view.getUint16(0, false);
  if (bytes.length < 2 + packetLength + 1) throw new PacketError('truncated envelope');
  const packet = bytes.slice(2, 2 + packetLength);
  const count = bytes[2 + packetLength];
  const start = 3 + packetLength;
  if (bytes.length !== start + count * TRAIL_ENTRY_BYTES) throw new PacketError('trail length does not match');
  const trail: TrailHop[] = [];
  for (let i = 0; i < count; i++) {
    const at = start + i * TRAIL_ENTRY_BYTES;
    trail.push({
      relayId: toHex(bytes.slice(at, at + 4)),
      seenAt: view.getUint32(at + 4, false),
      lat: fromCoord(view.getInt16(at + 8, false)),
      lng: fromCoord(view.getInt16(at + 10, false)),
    });
  }
  return { packet, trail };
}

export function msgHash(msgId: Uint8Array): string {
  const hash = toHex(blake2b(msgId, { dkLen: 4 }));
  return hash === PRESENCE_HASH ? '00000001' : hash;
}
```

- [ ] **Step 4: Envelope vectors.** Append to `frontend/mobile/src/beacon/testVectors.ts`:

```ts
export function buildEnvelopeVectors() {
  const { vectors } = buildVectors();
  const packet = vectors[0].packet_b64;
  const trails: TrailHop[][] = [
    [],
    [{ relayId: 'a1b2c3d4', seenAt: 1790000010, lat: 18.94, lng: 72.84 }],
    [
      { relayId: 'a1b2c3d4', seenAt: 1790000010, lat: 18.94, lng: 72.84 },
      { relayId: '0000ffff', seenAt: 1790000020, lat: null, lng: null },
    ],
  ];
  return {
    _note: 'Generated by frontend/mobile/scripts/gen-beacon-vectors.ts from beacon_vectors.json packets.',
    vectors: trails.map((trail, i) => ({
      name: `trail_${trail.length}`,
      packet_b64: packet,
      envelope_b64: toBase64(encodeEnvelope(fromBase64(packet), trail)),
      trail,
      index: i,
    })),
  };
}
```

with imports added at the top of `testVectors.ts`: `import { encodeEnvelope, type TrailHop } from './envelope';` and extend the `./packet` import with `fromBase64`.

In `frontend/mobile/scripts/gen-beacon-vectors.ts` also write the envelope file:

```ts
import { buildEnvelopeVectors, buildVectors } from '../src/beacon/testVectors';
```

and after the existing write add:

```ts
const envelopeOut = path.resolve(process.cwd(), '../../fixtures/beacon_envelope_vectors.json');
writeFileSync(envelopeOut, JSON.stringify(buildEnvelopeVectors(), null, 2) + '\n');
console.log(`wrote ${envelopeOut}`);
```

In `frontend/mobile/src/beacon/vectors.test.ts` add a second `it` that compares `fixtures/beacon_envelope_vectors.json` with `buildEnvelopeVectors()` (same pattern as the existing test).

- [ ] **Step 5: Generate and run.** `npm run gen:beacon-vectors`, then `npm test` → all pass (90 + 6 envelope + 1 vector), `npm run typecheck` clean. `fixtures/beacon_vectors.json` must be byte-identical to before (the existing vector test proves it).

---

### Task 2: Relay decisions and upload queue (pure TS)

**Files:**
- Create: `frontend/mobile/src/beacon/relay.ts`
- Test: `frontend/mobile/src/beacon/relay.test.ts`

**Interfaces:**
- Consumes: Task 1 (`encodeEnvelope`, `TrailHop`), `packet.ts` (`PacketHeader`, `decodePacket`, `withHopCount`, `MAX_AGE_SECONDS`, `toBase64`), `beaconSim.ts` (`RelayHopOut`).
- Produces: `RELAY_LIMIT_PER_MINUTE = 6`, `MAX_FUTURE_SKEW_SECONDS = 300`, `type RelayReason = 'ok' | 'seen' | 'hop_limit' | 'expired' | 'rate_limited'`, `decideRelay(header, nowSec, seenBefore, relaysLastMinute): { relay: boolean; reason: RelayReason }`, `prepareRelay(packet, trail, me: TrailHop): Uint8Array` (envelope with hop+1 and `me` appended, coords rounded to 2 dp), `uploadPath(trail, me): RelayHopOut[]`, `type SeenMap = Record<string, number>`, `pruneSeen(seen, nowSec): SeenMap`, `countRecent(times: number[], nowSec, windowSec = 60): number`, `backoffSeconds(attempts): number`, `interface PendingUpload { msgIdHex: string; packetB64: string; relayPath: RelayHopOut[]; attempts: number; nextAt: number }`, `dueUploads(queue, nowSec): PendingUpload[]`, `afterFailure(item, nowSec): PendingUpload`.

- [ ] **Step 1: Failing tests** `frontend/mobile/src/beacon/relay.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeEnvelope } from './envelope';
import { decodePacket, encodePacket, type PacketHeader } from './packet';
import {
  RELAY_LIMIT_PER_MINUTE, afterFailure, backoffSeconds, countRecent, decideRelay, dueUploads, prepareRelay, pruneSeen, uploadPath,
  type PendingUpload,
} from './relay';

const NOW = 1790000100;
const header = (over: Partial<PacketHeader> = {}): PacketHeader => ({
  version: 1, type: 'sos', msgId: new Uint8Array(16).fill(3), createdAt: NOW - 60, ttl: 6, hopCount: 1, ...over,
});

describe('relay decisions', () => {
  it('relays a fresh packet', () => {
    assert.deepEqual(decideRelay(header(), NOW, false, 0), { relay: true, reason: 'ok' });
  });

  it('drops seen, hop-limited and expired packets', () => {
    assert.equal(decideRelay(header(), NOW, true, 0).reason, 'seen');
    assert.equal(decideRelay(header({ hopCount: 6 }), NOW, false, 0).reason, 'hop_limit');
    assert.equal(decideRelay(header({ hopCount: 5 }), NOW, false, 0).reason, 'ok');
    assert.equal(decideRelay(header({ createdAt: NOW - 1801 }), NOW, false, 0).reason, 'expired');
    assert.equal(decideRelay(header({ createdAt: NOW + 301 }), NOW, false, 0).reason, 'expired');
  });

  it('rate limits relaying', () => {
    assert.equal(decideRelay(header(), NOW, false, RELAY_LIMIT_PER_MINUTE - 1).reason, 'ok');
    assert.equal(decideRelay(header(), NOW, false, RELAY_LIMIT_PER_MINUTE).reason, 'rate_limited');
    assert.equal(countRecent([NOW - 61, NOW - 59, NOW - 1, NOW], NOW), 3);
  });

  it('prepares a relayed envelope with hop+1 and a coarse trail entry', () => {
    const packet = encodePacket(header(), new Uint8Array(30).fill(9));
    const me = { relayId: 'deadbeef', seenAt: NOW, lat: 18.93987, lng: 72.83551 };
    const out = decodeEnvelope(prepareRelay(packet, [{ relayId: 'a1b2c3d4', seenAt: NOW - 5, lat: null, lng: null }], me));
    assert.equal(decodePacket(out.packet).header.hopCount, 2);
    assert.deepEqual(out.packet.slice(24), packet.slice(24));
    assert.deepEqual(out.trail.map((h) => h.relayId), ['a1b2c3d4', 'deadbeef']);
    assert.deepEqual([out.trail[1].lat, out.trail[1].lng], [18.94, 72.84]);
  });

  it('builds the upload path including the uploader', () => {
    const path = uploadPath([{ relayId: 'a1b2c3d4', seenAt: NOW - 5, lat: 1.23, lng: null }], { relayId: 'deadbeef', seenAt: NOW, lat: null, lng: null });
    assert.deepEqual(path, [
      { relay: 'a1b2c3d4', seen_at: new Date((NOW - 5) * 1000).toISOString(), lat: 1.23, lng: null },
      { relay: 'deadbeef', seen_at: new Date(NOW * 1000).toISOString(), lat: null, lng: null },
    ]);
  });

  it('prunes old seen entries', () => {
    assert.deepEqual(pruneSeen({ a: NOW - 1801, b: NOW - 10 }, NOW), { b: NOW - 10 });
  });

  it('backs off uploads and finds due ones', () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(backoffSeconds), [2, 4, 8, 16, 32, 60, 60]);
    const item: PendingUpload = { msgIdHex: 'aa', packetB64: 'x', relayPath: [], attempts: 0, nextAt: NOW };
    const failed = afterFailure(item, NOW);
    assert.deepEqual([failed.attempts, failed.nextAt], [1, NOW + 2]);
    assert.deepEqual(dueUploads([item, failed], NOW).map((i) => i.attempts), [0]);
  });
});
```

- [ ] **Step 2: Run to verify failure** (`npx tsx --test src/beacon/relay.test.ts` → module not found).

- [ ] **Step 3: `frontend/mobile/src/beacon/relay.ts`:**

```ts
import type { RelayHopOut } from './beaconSim';
import { encodeEnvelope, type TrailHop } from './envelope';
import { MAX_AGE_SECONDS, decodePacket, withHopCount, type PacketHeader } from './packet';

export const RELAY_LIMIT_PER_MINUTE = 6;
export const MAX_FUTURE_SKEW_SECONDS = 300;

export type RelayReason = 'ok' | 'seen' | 'hop_limit' | 'expired' | 'rate_limited';
export type SeenMap = Record<string, number>;

export interface PendingUpload {
  msgIdHex: string;
  packetB64: string;
  relayPath: RelayHopOut[];
  attempts: number;
  nextAt: number;
}

export function decideRelay(header: PacketHeader, nowSec: number, seenBefore: boolean, relaysLastMinute: number): { relay: boolean; reason: RelayReason } {
  if (seenBefore) return { relay: false, reason: 'seen' };
  if (header.hopCount >= header.ttl) return { relay: false, reason: 'hop_limit' };
  const age = nowSec - header.createdAt;
  if (age > MAX_AGE_SECONDS || age < -MAX_FUTURE_SKEW_SECONDS) return { relay: false, reason: 'expired' };
  if (relaysLastMinute >= RELAY_LIMIT_PER_MINUTE) return { relay: false, reason: 'rate_limited' };
  return { relay: true, reason: 'ok' };
}

const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export function prepareRelay(packet: Uint8Array, trail: TrailHop[], me: TrailHop): Uint8Array {
  const { header } = decodePacket(packet);
  const hop: TrailHop = { relayId: me.relayId, seenAt: me.seenAt, lat: round2(me.lat), lng: round2(me.lng) };
  return encodeEnvelope(withHopCount(packet, header.hopCount + 1), [...trail, hop]);
}

export function uploadPath(trail: TrailHop[], me: TrailHop): RelayHopOut[] {
  return [...trail, me].map((h) => ({
    relay: h.relayId,
    seen_at: new Date(h.seenAt * 1000).toISOString(),
    lat: round2(h.lat),
    lng: round2(h.lng),
  }));
}

export function pruneSeen(seen: SeenMap, nowSec: number): SeenMap {
  return Object.fromEntries(Object.entries(seen).filter(([, at]) => nowSec - at <= MAX_AGE_SECONDS));
}

export function countRecent(times: number[], nowSec: number, windowSec = 60): number {
  return times.filter((t) => nowSec - t < windowSec).length;
}

export function backoffSeconds(attempts: number): number {
  return Math.min(60, 2 ** (attempts + 1));
}

export function dueUploads(queue: PendingUpload[], nowSec: number): PendingUpload[] {
  return queue.filter((item) => item.nextAt <= nowSec);
}

export function afterFailure(item: PendingUpload, nowSec: number): PendingUpload {
  return { ...item, attempts: item.attempts + 1, nextAt: nowSec + backoffSeconds(item.attempts) };
}
```

- [ ] **Step 4:** `npm test` all pass, `npm run typecheck` clean.

---

### Task 3: Beacon Link controller (testable with fakes) and API client

**Files:**
- Modify: `frontend/mobile/src/api/client.ts` (add beacon endpoints + types)
- Create: `frontend/mobile/src/beacon/beaconLink.ts`
- Test: `frontend/mobile/src/beacon/beaconLink.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2, `crypto.ts` (`buildPacket`, `generateDeviceKey`, `DeviceKey`), `packet.ts`, `ApiError` from the client.
- Produces in `client.ts`: types `BeaconRelayHop`, `BeaconRelayResponse`; `api.beaconPublicKey()`, `api.registerBeaconDevice(deviceId, publicKeyB64)`, `api.relayBeacon(packetB64, relayPath)`.
- Produces in `beaconLink.ts`: interfaces `BeaconNative { start(o: { scan: boolean; notificationTitle?: string }): Promise<void>; stop(): Promise<void>; serve(envelopeB64: string | null, hashHex: string | null): Promise<void> }`, `BeaconApi` (the three client methods), `KeyValueStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> }`, `BeaconDeps { native, api, store, secureStore, nowMs(): number, location(): { lat: number; lng: number } | null, userId(): string | null, onEvent?(e: BeaconEvent): void }`, `type BeaconEvent`, `createBeaconLink(deps)` returning `{ prepare(), setRelayMode(on), relayModeOn(), startSos(reason), cancelSos(), stopSos(), handleEnvelope(envelopeB64), flushUploads(), status() }`, and `NOT_SET_UP_MESSAGE`.

- [ ] **Step 1: Client endpoints.** In `frontend/mobile/src/api/client.ts` add after the `SessionStart` interface:

```ts
export interface BeaconRelayHop { relay: string; seen_at: string | null; lat: number | null; lng: number | null }
export interface BeaconRelayResponse { accepted: boolean; duplicate: boolean; reason: string; alert_event_id: string | null }
```

and inside the returned object, after `sendTestAlert`:

```ts
    beaconPublicKey: (): Promise<{ public_key: string; version: number }> =>
      request(opts.apiUrl, 'GET', '/api/beacon/public-key', undefined, false),
    registerBeaconDevice: (deviceId: string, publicKey: string): Promise<{ device_id: string; public_key: string }> =>
      api('POST', '/api/beacon/devices', { device_id: deviceId, public_key: publicKey }),
    relayBeacon: (packetB64: string, relayPath: BeaconRelayHop[]): Promise<BeaconRelayResponse> =>
      api('POST', '/api/beacon/relay', { packet_b64: packetB64, relay_path: relayPath }),
```

- [ ] **Step 2: Failing tests** `frontend/mobile/src/beacon/beaconLink.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import nacl from 'tweetnacl';
import { ApiError } from '../api/client';
import { NOT_SET_UP_MESSAGE, createBeaconLink, type BeaconDeps } from './beaconLink';
import { buildPacket, deviceKeyFromSeed, openSealed } from './crypto';
import { decodeEnvelope, encodeEnvelope, msgHash } from './envelope';
import { decodePacket, fromBase64, toBase64, toHex } from './packet';

const backend = nacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(1));
const NOW_MS = 1790000100_000;

function memoryStore() {
  const data = new Map<string, string>();
  return { data, get: async (k: string) => data.get(k) ?? null, set: async (k: string, v: string) => void data.set(k, v) };
}

function setup(opts: { online?: boolean } = {}) {
  const served: Array<{ envelope: string | null; hash: string | null }> = [];
  const started: boolean[] = [];
  const uploads: Array<{ packetB64: string; relayPath: unknown[] }> = [];
  const events: string[] = [];
  let online = opts.online ?? true;
  let now = NOW_MS;
  const deps: BeaconDeps = {
    native: {
      start: async (o) => void started.push(o.scan),
      stop: async () => void started.push(false),
      serve: async (envelope, hash) => void served.push({ envelope, hash }),
    },
    api: {
      beaconPublicKey: async () => {
        if (!online) throw new ApiError(0, 'offline');
        return { public_key: toBase64(backend.publicKey), version: 1 };
      },
      registerBeaconDevice: async (deviceId, publicKey) => ({ device_id: deviceId, public_key: publicKey }),
      relayBeacon: async (packetB64, relayPath) => {
        if (!online) throw new ApiError(0, 'offline');
        uploads.push({ packetB64, relayPath });
        return { accepted: true, duplicate: false, reason: 'ok', alert_event_id: 'alert-1' };
      },
    },
    store: memoryStore(),
    secureStore: memoryStore(),
    nowMs: () => now,
    location: () => ({ lat: 18.9401, lng: 72.8356 }),
    userId: () => 'user-1',
    onEvent: (e) => void events.push(e.type),
  };
  return {
    deps, served, started, uploads, events,
    setOnline: (v: boolean) => { online = v; },
    advance: (ms: number) => { now += ms; },
  };
}

function foreignEnvelope(opts: { hopCount?: number; msgFill?: number } = {}) {
  const device = deviceKeyFromSeed('other-phone', new Uint8Array(32).fill(5));
  const { packet } = buildPacket({
    type: 'sos', device, userId: 'someone', alertId: 'a-2', reason: 'manual', backendPublicKey: backend.publicKey,
    now: NOW_MS / 1000 - 30, msgId: new Uint8Array(16).fill(opts.msgFill ?? 9),
  });
  const bumped = packet.slice();
  bumped[23] = opts.hopCount ?? 0;
  return toBase64(encodeEnvelope(bumped, [{ relayId: 'a1b2c3d4', seenAt: NOW_MS / 1000 - 20, lat: null, lng: null }]));
}

describe('beacon link controller', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => { t = setup(); });

  it('refuses to start an SOS before setup', async () => {
    const link = createBeaconLink(t.deps);
    await assert.rejects(link.startSos('manual'), new RegExp(NOT_SET_UP_MESSAGE));
  });

  it('prepares keys once online and starts broadcasting an SOS', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    assert.ok(await t.deps.secureStore.get('beacon.device_secret'));
    assert.ok(await t.deps.store.get('beacon.backend_key'));
    await link.startSos('codeword');
    const last = t.served[t.served.length - 1];
    const { packet, trail } = decodeEnvelope(fromBase64(last.envelope!));
    const { header, ciphertext } = decodePacket(packet);
    assert.equal(header.hopCount, 0);
    assert.deepEqual(trail, []);
    assert.equal(last.hash, msgHash(header.msgId));
    assert.ok(openSealed(backend, ciphertext));
    assert.deepEqual(t.started, [true]);
    assert.ok(t.events.includes('sos_broadcasting'));
  });

  it('uploads immediately when online and does not relay', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    await link.handleEnvelope(foreignEnvelope());
    assert.equal(t.uploads.length, 1);
    assert.equal((t.uploads[0].relayPath as unknown[]).length, 2);
    assert.equal(t.served.length, 0);
    assert.ok(t.events.includes('uploaded'));
  });

  it('queues and relays when the upload cannot reach the server', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    t.setOnline(false);
    await link.handleEnvelope(foreignEnvelope());
    assert.equal(t.uploads.length, 0);
    const relayed = decodeEnvelope(fromBase64(t.served[t.served.length - 1].envelope!));
    assert.equal(decodePacket(relayed.packet).header.hopCount, 1);
    assert.equal(relayed.trail.length, 2);
    assert.equal(link.status().queued, 1);
    t.setOnline(true);
    t.advance(3000);
    await link.flushUploads();
    assert.equal(t.uploads.length, 1);
    assert.equal(link.status().queued, 0);
  });

  it('ignores duplicates and its own SOS when a relay serves it back', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    t.setOnline(false);
    await link.handleEnvelope(foreignEnvelope());
    const servedAfterFirst = t.served.length;
    await link.handleEnvelope(foreignEnvelope());
    assert.equal(t.served.length, servedAfterFirst);
    await link.startSos('manual');
    const mine = t.served[t.served.length - 1].envelope!;
    const count = t.served.length;
    await link.handleEnvelope(mine);
    assert.equal(t.served.length, count);
    assert.ok(t.events.includes('dropped'));
  });

  it('drops garbage envelopes', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    await link.handleEnvelope('not base64 !!');
    await link.handleEnvelope(toBase64(new Uint8Array([0, 5, 1])));
    assert.equal(t.uploads.length, 0);
    assert.equal(t.served.length, 0);
  });

  it('rate limits relays to six a minute', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    t.setOnline(false);
    for (let i = 0; i < 8; i++) await link.handleEnvelope(foreignEnvelope({ msgFill: 20 + i }));
    assert.equal(t.served.length, 6);
  });

  it('cancels with a cancel packet for the same phone alert', async () => {
    const link = createBeaconLink(t.deps);
    await link.prepare();
    t.setOnline(false);
    await link.startSos('manual');
    await link.cancelSos();
    const last = decodeEnvelope(fromBase64(t.served[t.served.length - 1].envelope!));
    assert.equal(decodePacket(last.packet).header.type, 'cancel');
    assert.equal(link.status().sos, null);
  });

  it('relay mode is off by default and persists', async () => {
    const link = createBeaconLink(t.deps);
    assert.equal(await link.relayModeOn(), false);
    await link.setRelayMode(true);
    assert.equal(await link.relayModeOn(), true);
    assert.deepEqual(t.started, [true]);
  });
});
```

- [ ] **Step 3: Run to verify failure** (`npx tsx --test src/beacon/beaconLink.test.ts` → module not found).

- [ ] **Step 4: `frontend/mobile/src/beacon/beaconLink.ts`:**

```ts
import nacl from 'tweetnacl';
import { ApiError, type BeaconRelayHop, type BeaconRelayResponse } from '../api/client';
import { buildPacket, generateDeviceKey, type DeviceKey } from './crypto';
import { decodeEnvelope, encodeEnvelope, msgHash, type TrailHop } from './envelope';
import { PacketError, decodePacket, fromBase64, toBase64, toHex } from './packet';
import {
  afterFailure, countRecent, decideRelay, dueUploads, prepareRelay, pruneSeen, uploadPath,
  type PendingUpload, type SeenMap,
} from './relay';

export const NOT_SET_UP_MESSAGE = 'Beacon Link is not set up yet. Open the app once with internet to enable it.';

export interface BeaconNative {
  start(options: { scan: boolean; notificationTitle?: string }): Promise<void>;
  stop(): Promise<void>;
  serve(envelopeB64: string | null, hashHex: string | null): Promise<void>;
}

export interface BeaconApi {
  beaconPublicKey(): Promise<{ public_key: string; version: number }>;
  registerBeaconDevice(deviceId: string, publicKey: string): Promise<unknown>;
  relayBeacon(packetB64: string, relayPath: BeaconRelayHop[]): Promise<BeaconRelayResponse>;
}

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export type BeaconEvent =
  | { type: 'sos_broadcasting'; msgIdHex: string }
  | { type: 'sos_stopped' }
  | { type: 'relayed'; hops: number }
  | { type: 'uploaded'; reason: string; alertId: string | null }
  | { type: 'queued'; queued: number }
  | { type: 'dropped'; reason: string };

export interface BeaconDeps {
  native: BeaconNative;
  api: BeaconApi;
  store: KeyValueStore;
  secureStore: KeyValueStore;
  nowMs(): number;
  location(): { lat: number; lng: number } | null;
  userId(): string | null;
  onEvent?(event: BeaconEvent): void;
}

const KEYS = {
  deviceId: 'beacon.device_id',
  deviceSecret: 'beacon.device_secret',
  backendKey: 'beacon.backend_key',
  relayMode: 'beacon.relay_mode',
  relayDay: 'beacon.relay_day',
  relayId: 'beacon.relay_id',
};

const isOffline = (err: unknown) => err instanceof ApiError && err.status === 0;

export function createBeaconLink(deps: BeaconDeps) {
  let seen: SeenMap = {};
  let relayTimes: number[] = [];
  let queue: PendingUpload[] = [];
  let sos: { alertId: string; msgIdHex: string; reason: 'codeword' | 'manual' } | null = null;
  let scanning = false;
  const nowSec = () => Math.floor(deps.nowMs() / 1000);
  const emit = (event: BeaconEvent) => deps.onEvent?.(event);

  async function deviceKey(): Promise<DeviceKey | null> {
    const [id, secret] = await Promise.all([deps.store.get(KEYS.deviceId), deps.secureStore.get(KEYS.deviceSecret)]);
    if (!id || !secret) return null;
    const secretKey = fromBase64(secret);
    return { deviceId: id, secretKey, publicKey: secretKey.slice(32) };
  }

  async function relayId(): Promise<string> {
    const day = new Date(deps.nowMs()).toISOString().slice(0, 10);
    if ((await deps.store.get(KEYS.relayDay)) === day) {
      const existing = await deps.store.get(KEYS.relayId);
      if (existing) return existing;
    }
    const fresh = toHex(nacl.randomBytes(4));
    await deps.store.set(KEYS.relayDay, day);
    await deps.store.set(KEYS.relayId, fresh);
    return fresh;
  }

  async function me(): Promise<TrailHop> {
    const loc = deps.location();
    return { relayId: await relayId(), seenAt: nowSec(), lat: loc?.lat ?? null, lng: loc?.lng ?? null };
  }

  async function ensureRunning() {
    if (scanning) return;
    await deps.native.start({ scan: true, notificationTitle: 'SilentSignal Beacon Link active' });
    scanning = true;
  }

  async function prepare(): Promise<void> {
    let device = await deviceKey();
    if (!device) {
      const fresh = generateDeviceKey(`android-${toHex(nacl.randomBytes(6))}`);
      await deps.secureStore.set(KEYS.deviceSecret, toBase64(fresh.secretKey));
      await deps.store.set(KEYS.deviceId, fresh.deviceId);
      device = fresh;
    }
    try {
      const { public_key } = await deps.api.beaconPublicKey();
      await deps.store.set(KEYS.backendKey, public_key);
      await deps.api.registerBeaconDevice(device.deviceId, toBase64(device.publicKey));
    } catch (err) {
      if (!isOffline(err)) throw err;
    }
  }

  async function serveEnvelope(envelope: Uint8Array, msgId: Uint8Array) {
    await deps.native.serve(toBase64(envelope), msgHash(msgId));
  }

  async function startSos(reason: 'codeword' | 'manual'): Promise<void> {
    const [device, backendKey, userId] = [await deviceKey(), await deps.store.get(KEYS.backendKey), deps.userId()];
    if (!device || !backendKey || !userId) throw new Error(NOT_SET_UP_MESSAGE);
    const loc = deps.location();
    const alertId = sos?.alertId ?? toHex(nacl.randomBytes(16));
    const { packet, msgId } = buildPacket({
      type: 'sos', device, userId, alertId, reason,
      location: loc ? { lat: Math.round(loc.lat * 1e6) / 1e6, lng: Math.round(loc.lng * 1e6) / 1e6, accuracy: null, fixAt: nowSec() } : null,
      backendPublicKey: fromBase64(backendKey), now: nowSec(),
    });
    const msgIdHex = toHex(msgId);
    seen[msgIdHex] = nowSec();
    sos = { alertId, msgIdHex, reason };
    await serveEnvelope(encodeEnvelope(packet, []), msgId);
    await ensureRunning();
    emit({ type: 'sos_broadcasting', msgIdHex });
  }

  async function cancelSos(): Promise<void> {
    if (!sos) return;
    const [device, backendKey, userId] = [await deviceKey(), await deps.store.get(KEYS.backendKey), deps.userId()];
    const current = sos;
    sos = null;
    if (!device || !backendKey || !userId) return;
    const { packet, msgId } = buildPacket({
      type: 'cancel', device, userId, alertId: current.alertId, backendPublicKey: fromBase64(backendKey), now: nowSec(),
    });
    seen[toHex(msgId)] = nowSec();
    await serveEnvelope(encodeEnvelope(packet, []), msgId);
    try {
      await deps.api.relayBeacon(toBase64(packet), []);
    } catch (err) {
      if (!isOffline(err)) throw err;
    }
    emit({ type: 'sos_stopped' });
  }

  async function stopSos(): Promise<void> {
    sos = null;
    await deps.native.serve(null, null);
    if (!(await relayModeOn())) {
      await deps.native.stop();
      scanning = false;
    }
    emit({ type: 'sos_stopped' });
  }

  async function upload(item: PendingUpload): Promise<'done' | 'offline'> {
    try {
      const res = await deps.api.relayBeacon(item.packetB64, item.relayPath);
      emit({ type: 'uploaded', reason: res.reason, alertId: res.alert_event_id });
      return 'done';
    } catch (err) {
      if (isOffline(err)) return 'offline';
      emit({ type: 'dropped', reason: err instanceof Error ? err.message : 'upload failed' });
      return 'done';
    }
  }

  async function handleEnvelope(envelopeB64: string): Promise<void> {
    let packet: Uint8Array;
    let trail: TrailHop[];
    let header;
    try {
      ({ packet, trail } = decodeEnvelope(fromBase64(envelopeB64)));
      header = decodePacket(packet).header;
    } catch (err) {
      emit({ type: 'dropped', reason: err instanceof PacketError ? err.message : 'unreadable envelope' });
      return;
    }
    const now = nowSec();
    seen = pruneSeen(seen, now);
    relayTimes = relayTimes.filter((t) => now - t < 60);
    const msgIdHex = toHex(header.msgId);
    if (sos?.msgIdHex === msgIdHex) {
      emit({ type: 'dropped', reason: 'own' });
      return;
    }
    const verdict = decideRelay(header, now, msgIdHex in seen, countRecent(relayTimes, now));
    if (verdict.reason === 'seen' || verdict.reason === 'expired') {
      emit({ type: 'dropped', reason: verdict.reason });
      return;
    }
    seen[msgIdHex] = now;
    const self = await me();
    const item: PendingUpload = { msgIdHex, packetB64: toBase64(packet), relayPath: uploadPath(trail, self), attempts: 0, nextAt: now };
    if ((await upload(item)) === 'done') return;
    queue.push(afterFailure(item, now));
    emit({ type: 'queued', queued: queue.length });
    if (!verdict.relay) {
      emit({ type: 'dropped', reason: verdict.reason });
      return;
    }
    relayTimes.push(now);
    await serveEnvelope(prepareRelay(packet, trail, self), header.msgId);
    await ensureRunning();
    emit({ type: 'relayed', hops: header.hopCount + 1 });
  }

  async function flushUploads(): Promise<void> {
    const now = nowSec();
    const due = dueUploads(queue, now);
    for (const item of due) {
      const result = await upload(item);
      queue = queue.filter((q) => q !== item);
      if (result === 'offline') queue.push(afterFailure(item, now));
    }
  }

  async function relayModeOn(): Promise<boolean> {
    return (await deps.store.get(KEYS.relayMode)) === 'on';
  }

  async function setRelayMode(on: boolean): Promise<void> {
    await deps.store.set(KEYS.relayMode, on ? 'on' : 'off');
    if (on) {
      await ensureRunning();
    } else if (!sos) {
      await deps.native.stop();
      scanning = false;
    }
  }

  function status() {
    return { sos: sos ? { ...sos } : null, queued: queue.length, relayedLastMinute: relayTimes.length };
  }

  return { prepare, setRelayMode, relayModeOn, startSos, cancelSos, stopSos, handleEnvelope, flushUploads, status };
}

export type BeaconLink = ReturnType<typeof createBeaconLink>;
```

Note on the rate-limit test: relays that are rate limited are still queued for upload (so the SOS is not lost) but not served; the test counts serves.

- [ ] **Step 5:** `npm test` all pass; `npm run typecheck` clean. If `status().queued` in the rate-limit scenario matters for a later assertion, it equals 8 (every packet queued).

---

### Task 4: Kotlin native module, runtime adapters, build config

**Files:**
- Create: `frontend/mobile/modules/beacon-link/expo-module.config.json`
- Create: `frontend/mobile/modules/beacon-link/android/build.gradle`
- Create: `frontend/mobile/modules/beacon-link/android/src/main/AndroidManifest.xml`
- Create: `frontend/mobile/modules/beacon-link/android/src/main/java/expo/modules/beaconlink/BeaconLinkModule.kt`
- Create: `.../BeaconLinkBus.kt`, `.../BleEngine.kt`, `.../BeaconLinkService.kt`
- Create: `frontend/mobile/src/beacon/nativeBeacon.ts`
- Create: `frontend/mobile/src/beacon/keyStore.ts`, `frontend/mobile/src/beacon/keyStore.native.ts`
- Create: `frontend/mobile/src/beacon/prng.ts`, `frontend/mobile/src/beacon/prng.native.ts`
- Create: `frontend/mobile/src/beacon/permissions.ts`
- Create: `frontend/mobile/eas.json`
- Modify: `frontend/mobile/app.json`, `frontend/mobile/package.json` (via `npx expo install`)

**Interfaces:**
- Native module name `BeaconLink`. Functions: `isSupported(): boolean`, `start({ scan: boolean, notificationTitle?: string }): Promise<void>`, `stop(): Promise<void>`, `serve(envelopeBase64: string | null, hashHex: string | null): Promise<void>`, `forget(hashHex: string): void`. Events: `onEnvelope { envelopeBase64: string, rssi: number, hash: string }`, `onNearby { key: string, rssi: number, hash: string }`, `onServed { hash: string }`, `onState { state: 'running' | 'stopped' | 'error', detail?: string }`.
- `nativeBeacon.ts` exports `beaconNative: (BeaconNative & { isSupported(): boolean; addListener(event, cb): { remove(): void } }) | null`.
- `keyStore.ts` / `.native.ts` export `appStore: KeyValueStore` (AsyncStorage) and `secureStore: KeyValueStore` (expo-secure-store on native, AsyncStorage on web).
- `permissions.ts` exports `requestBeaconPermissions(): Promise<{ granted: boolean; missing: string[] }>`.

- [ ] **Step 1: Read the docs.** Read `https://docs.expo.dev/modules/get-started/` and `https://docs.expo.dev/modules/module-api/` (events, `AsyncFunction`, `sendEvent`) for SDK 57, and the Android BLE pages you need. Confirm local modules in `modules/` are autolinked. If the v57 `build.gradle` template differs from Step 3, follow the docs and ledger the ruling.

- [ ] **Step 2: Dependencies.** In `frontend/mobile`: `npx expo install expo-secure-store expo-crypto expo-build-properties`.

- [ ] **Step 3: Module files.**

`expo-module.config.json`:

```json
{
  "platforms": ["android"],
  "android": { "modules": ["expo.modules.beaconlink.BeaconLinkModule"] }
}
```

`android/build.gradle`:

```gradle
apply plugin: 'com.android.library'

group = 'expo.modules.beaconlink'
version = '0.1.0'

def expoModulesCorePlugin = new File(project(":expo-modules-core").projectDir.absolutePath, "ExpoModulesCorePlugin.gradle")
apply from: expoModulesCorePlugin
applyKotlinExpoModulesCorePlugin()
useCoreDependencies()
useExpoPublishing()

android {
  namespace "expo.modules.beaconlink"
  defaultConfig {
    versionCode 1
    versionName "0.1.0"
  }
}

dependencies {
  implementation "androidx.core:core-ktx:1.13.1"
}
```

`android/src/main/AndroidManifest.xml`:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />
  <uses-permission android:name="android.permission.BLUETOOTH_ADMIN" android:maxSdkVersion="30" />
  <uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
  <uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />
  <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
  <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
  <uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />
  <application>
    <service
      android:name="expo.modules.beaconlink.BeaconLinkService"
      android:exported="false"
      android:foregroundServiceType="connectedDevice" />
  </application>
</manifest>
```

`BeaconLinkBus.kt`:

```kotlin
package expo.modules.beaconlink

import java.util.concurrent.ConcurrentHashMap

object BeaconLinkBus {
  @Volatile var listener: ((String, Map<String, Any?>) -> Unit)? = null
  @Volatile var engine: BleEngine? = null
  @Volatile var served: ByteArray? = null
  @Volatile var servedHash: String? = null
  val seen = ConcurrentHashMap<String, Long>()

  fun emit(name: String, body: Map<String, Any?>) {
    listener?.invoke(name, body)
  }

  fun serve(envelope: ByteArray?, hashHex: String?) {
    served = envelope
    servedHash = hashHex
    if (hashHex != null) seen[hashHex] = System.currentTimeMillis()
    engine?.refreshAdvertising()
  }
}
```

`BleEngine.kt`:

```kotlin
package expo.modules.beaconlink

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattServer
import android.bluetooth.BluetoothGattServerCallback
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.util.Base64
import java.util.ArrayDeque
import java.util.UUID

@SuppressLint("MissingPermission")
class BleEngine(private val context: Context) {
  companion object {
    val SERVICE_UUID: UUID = UUID.fromString("5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1")
    val PACKET_UUID: UUID = UUID.fromString("5e1e0001-5157-4c2b-9c1a-6b3e6e0a51a1")
    private const val PRESENCE = "00000000"
    private const val SEEN_TTL_MS = 30 * 60 * 1000L
    private const val READ_TIMEOUT_MS = 10_000L

    fun isSupported(context: Context): Boolean {
      val manager = context.getSystemService(BluetoothManager::class.java)
      return manager?.adapter != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
    }

    fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

    fun unhex(value: String): ByteArray = ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
  }

  private val manager = context.getSystemService(BluetoothManager::class.java)
  private val handler = Handler(Looper.getMainLooper())
  private val parcelUuid = ParcelUuid(SERVICE_UUID)
  private var gattServer: BluetoothGattServer? = null
  private var advertising: AdvertiseCallback? = null
  private var scanning: ScanCallback? = null
  private val reads = ArrayDeque<Triple<BluetoothDevice, String, Int>>()
  private var current: BluetoothGatt? = null

  fun start(scan: Boolean) {
    val adapter = manager?.adapter
    if (adapter == null || !adapter.isEnabled) {
      BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "Bluetooth is off"))
      return
    }
    openServer()
    refreshAdvertising()
    if (scan) startScan()
    BeaconLinkBus.emit("onState", mapOf("state" to "running"))
  }

  fun stop() {
    handler.removeCallbacksAndMessages(null)
    advertising?.let { manager?.adapter?.bluetoothLeAdvertiser?.stopAdvertising(it) }
    advertising = null
    scanning?.let { manager?.adapter?.bluetoothLeScanner?.stopScan(it) }
    scanning = null
    current?.disconnect()
    current?.close()
    current = null
    reads.clear()
    gattServer?.close()
    gattServer = null
    BeaconLinkBus.emit("onState", mapOf("state" to "stopped"))
  }

  private fun openServer() {
    if (gattServer != null) return
    val server = manager?.openGattServer(context, serverCallback) ?: return
    val service = BluetoothGattService(SERVICE_UUID, BluetoothGattService.SERVICE_TYPE_PRIMARY)
    service.addCharacteristic(
      BluetoothGattCharacteristic(PACKET_UUID, BluetoothGattCharacteristic.PROPERTY_READ, BluetoothGattCharacteristic.PERMISSION_READ),
    )
    server.addService(service)
    gattServer = server
  }

  private val serverCallback = object : BluetoothGattServerCallback() {
    override fun onCharacteristicReadRequest(device: BluetoothDevice, requestId: Int, offset: Int, characteristic: BluetoothGattCharacteristic) {
      val value = BeaconLinkBus.served ?: ByteArray(0)
      if (characteristic.uuid != PACKET_UUID || offset > value.size) {
        gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_INVALID_OFFSET, offset, null)
        return
      }
      gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, offset, value.copyOfRange(offset, value.size))
      if (offset == 0 && value.isNotEmpty()) BeaconLinkBus.emit("onServed", mapOf("hash" to (BeaconLinkBus.servedHash ?: "")))
    }
  }

  fun refreshAdvertising() {
    val advertiser = manager?.adapter?.bluetoothLeAdvertiser ?: return
    advertising?.let { advertiser.stopAdvertising(it) }
    val hash = unhex(BeaconLinkBus.servedHash ?: PRESENCE)
    val settings = AdvertiseSettings.Builder()
      .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
      .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
      .setConnectable(true)
      .setTimeout(0)
      .build()
    val data = AdvertiseData.Builder()
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .addServiceData(parcelUuid, hash)
      .build()
    val callback = object : AdvertiseCallback() {
      override fun onStartFailure(errorCode: Int) {
        BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "advertise failed $errorCode"))
      }
    }
    advertising = callback
    advertiser.startAdvertising(settings, data, callback)
  }

  private fun startScan() {
    if (scanning != null) return
    val scanner = manager?.adapter?.bluetoothLeScanner ?: return
    val filter = ScanFilter.Builder().setServiceData(parcelUuid, ByteArray(0), ByteArray(0)).build()
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) = onResult(result)
      override fun onBatchScanResults(results: MutableList<ScanResult>) = results.forEach { onResult(it) }
      override fun onScanFailed(errorCode: Int) {
        BeaconLinkBus.emit("onState", mapOf("state" to "error", "detail" to "scan failed $errorCode"))
      }
    }
    scanning = callback
    scanner.startScan(listOf(filter), settings, callback)
  }

  private fun onResult(result: ScanResult) {
    val data = result.scanRecord?.getServiceData(parcelUuid) ?: return
    if (data.size < 4) return
    val hash = hex(data.copyOf(4))
    BeaconLinkBus.emit("onNearby", mapOf("key" to Integer.toHexString(result.device.address.hashCode()), "rssi" to result.rssi, "hash" to hash))
    if (hash == PRESENCE || hash == BeaconLinkBus.servedHash) return
    val now = System.currentTimeMillis()
    val last = BeaconLinkBus.seen[hash]
    if (last != null && now - last < SEEN_TTL_MS) return
    BeaconLinkBus.seen[hash] = now
    handler.post {
      reads.add(Triple(result.device, hash, result.rssi))
      if (current == null) readNext()
    }
  }

  private fun readNext() {
    val (device, hash, rssi) = reads.pollFirst() ?: return
    val callback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
          gatt.requestMtu(517)
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
          finish(gatt)
        }
      }

      override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        gatt.discoverServices()
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        val characteristic = gatt.getService(SERVICE_UUID)?.getCharacteristic(PACKET_UUID)
        if (status != BluetoothGatt.GATT_SUCCESS || characteristic == null || !gatt.readCharacteristic(characteristic)) {
          BeaconLinkBus.seen.remove(hash)
          gatt.disconnect()
        }
      }

      override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
        deliver(gatt, value, status)
      }

      @Deprecated("Deprecated in Java")
      override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
        if (Build.VERSION.SDK_INT < 33) deliver(gatt, characteristic.value ?: ByteArray(0), status)
      }

      private fun deliver(gatt: BluetoothGatt, value: ByteArray, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS && value.isNotEmpty()) {
          BeaconLinkBus.emit("onEnvelope", mapOf("envelopeBase64" to Base64.encodeToString(value, Base64.NO_WRAP), "rssi" to rssi, "hash" to hash))
        } else {
          BeaconLinkBus.seen.remove(hash)
        }
        gatt.disconnect()
      }
    }
    val gatt = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
    current = gatt
    handler.postDelayed({
      if (current === gatt) {
        BeaconLinkBus.seen.remove(hash)
        gatt.disconnect()
        finish(gatt)
      }
    }, READ_TIMEOUT_MS)
  }

  private fun finish(gatt: BluetoothGatt) {
    handler.post {
      gatt.close()
      if (current === gatt) current = null
      readNext()
    }
  }
}
```

`BeaconLinkService.kt`:

```kotlin
package expo.modules.beaconlink

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class BeaconLinkService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.beaconlink.START"
    const val ACTION_STOP = "expo.modules.beaconlink.STOP"
    private const val CHANNEL = "beacon_link"
    private const val NOTIFICATION_ID = 7201
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      BeaconLinkBus.engine?.stop()
      BeaconLinkBus.engine = null
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    showNotification(intent?.getStringExtra("title") ?: "SilentSignal Beacon Link active")
    val engine = BeaconLinkBus.engine ?: BleEngine(applicationContext).also { BeaconLinkBus.engine = it }
    engine.start(intent?.getBooleanExtra("scan", true) ?: true)
    return START_STICKY
  }

  private fun showNotification(title: String) {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Beacon Link", NotificationManager.IMPORTANCE_LOW))
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val content = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE)
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle(title)
      .setContentText("Passing encrypted SOS signals to phones nearby")
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setOngoing(true)
      .setContentIntent(content)
      .build()
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  override fun onDestroy() {
    BeaconLinkBus.engine?.stop()
    BeaconLinkBus.engine = null
    super.onDestroy()
  }
}
```

`BeaconLinkModule.kt`:

```kotlin
package expo.modules.beaconlink

import android.content.Intent
import android.os.Build
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BeaconLinkModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("BeaconLink")
    Events("onEnvelope", "onNearby", "onServed", "onState")

    OnCreate {
      BeaconLinkBus.listener = { name, body -> sendEvent(name, body) }
    }

    OnDestroy {
      BeaconLinkBus.listener = null
    }

    Function("isSupported") {
      BleEngine.isSupported(context)
    }

    AsyncFunction("start") { options: Map<String, Any?> ->
      val intent = Intent(context, BeaconLinkService::class.java).apply {
        action = BeaconLinkService.ACTION_START
        putExtra("scan", options["scan"] as? Boolean ?: true)
        putExtra("title", options["notificationTitle"] as? String ?: "SilentSignal Beacon Link active")
      }
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    AsyncFunction("stop") {
      context.startService(Intent(context, BeaconLinkService::class.java).apply { action = BeaconLinkService.ACTION_STOP })
    }

    AsyncFunction("serve") { envelopeBase64: String?, hashHex: String? ->
      BeaconLinkBus.serve(envelopeBase64?.let { Base64.decode(it, Base64.NO_WRAP) }, hashHex)
    }

    Function("forget") { hashHex: String ->
      BeaconLinkBus.seen.remove(hashHex)
    }
  }
}
```

- [ ] **Step 4: JS adapters.**

`frontend/mobile/src/beacon/nativeBeacon.ts`:

```ts
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { BeaconNative } from './beaconLink';

type Subscription = { remove(): void };
type NativeModuleShape = BeaconNative & {
  isSupported(): boolean;
  forget(hashHex: string): void;
  addListener(event: 'onEnvelope' | 'onNearby' | 'onServed' | 'onState', listener: (payload: Record<string, unknown>) => void): Subscription;
};

const loaded = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModuleShape>('BeaconLink') : null;

export const beaconNative: NativeModuleShape | null = loaded && loaded.isSupported() ? loaded : null;
```

`frontend/mobile/src/beacon/keyStore.ts`:

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValueStore } from './beaconLink';

export const appStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
};

export const secureStore: KeyValueStore = appStore;
```

`frontend/mobile/src/beacon/keyStore.native.ts`:

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { KeyValueStore } from './beaconLink';

export const appStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
};

export const secureStore: KeyValueStore = {
  get: (key) => SecureStore.getItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_')),
  set: (key, value) => SecureStore.setItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_'), value),
};
```

`frontend/mobile/src/beacon/prng.ts`:

```ts
export function installBeaconPrng(): void {}
```

`frontend/mobile/src/beacon/prng.native.ts`:

```ts
import * as Crypto from 'expo-crypto';
import nacl from 'tweetnacl';

export function installBeaconPrng(): void {
  nacl.setPRNG((target, length) => {
    target.set(Crypto.getRandomBytes(length));
  });
}
```

`frontend/mobile/src/beacon/permissions.ts`:

```ts
import { PermissionsAndroid, Platform, type Permission } from 'react-native';

export async function requestBeaconPermissions(): Promise<{ granted: boolean; missing: string[] }> {
  if (Platform.OS !== 'android') return { granted: false, missing: ['android'] };
  const version = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
  const wanted: Permission[] = version >= 31
    ? [
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  if (version >= 33) wanted.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  const result = await PermissionsAndroid.requestMultiple(wanted);
  const missing = wanted.filter((p) => result[p] !== PermissionsAndroid.RESULTS.GRANTED);
  return { granted: missing.length === 0, missing };
}
```

- [ ] **Step 5: app.json and eas.json.** In `frontend/mobile/app.json` `expo.plugins`, add:

```json
      [
        "expo-build-properties",
        { "android": { "usesCleartextTraffic": true } }
      ],
      "expo-secure-store"
```

`frontend/mobile/eas.json`:

```json
{
  "cli": { "version": ">= 16.0.0", "appVersionSource": "remote" },
  "build": {
    "preview": {
      "distribution": "internal",
      "android": { "buildType": "apk" },
      "env": {
        "EXPO_PUBLIC_API_URL": "http://CHANGE_ME_LAPTOP_LAN_IP:8000",
        "EXPO_PUBLIC_AGENTS_URL": "http://CHANGE_ME_LAPTOP_LAN_IP:8002"
      }
    }
  }
}
```

`CHANGE_ME_LAPTOP_LAN_IP` is replaced by the lead in Task 7 with the laptop's real LAN IP before building; it is a build-time value, not a code placeholder.

- [ ] **Step 6: Verify what can be verified locally.** `npx tsc --noEmit` clean, `npm test` still passes (the adapters are not imported by tests), `npx expo config --type public` prints the plugins without error, and `npx expo prebuild --platform android --no-install --clean` in a scratch copy is NOT required. Kotlin cannot be compiled on this PC (no Android SDK); it is compiled by the EAS build in Task 7. Re-read each Kotlin file once against the Android API reference for the SDK level (`compileSdk 36`) for signature mismatches.

---

### Task 5: App integration (session triggers, relay toggle, status line)

**Files:**
- Create: `frontend/mobile/src/beacon/runtime.ts`
- Create: `frontend/mobile/src/components/domain/BeaconRelayCard.tsx`
- Modify: `frontend/mobile/App.tsx` (call `installBeaconPrng()` once at startup)
- Modify: `frontend/mobile/src/screens/SessionScreen.tsx`
- Modify: `frontend/mobile/src/screens/SetupFormScreen.tsx`
- Modify: `frontend/mobile/src/components/domain/index.ts` (export `BeaconRelayCard`)

**Interfaces:**
- Consumes: Tasks 3 and 4.
- Produces: `getBeaconLink(api: ApiClient, userId: () => string | null): BeaconLink | null` (singleton; null when the native module is unavailable), and `useBeaconStatus(): { broadcasting: boolean; lastEvent: string | null }`.

- [ ] **Step 1: `runtime.ts`:**

```ts
import { useEffect, useState } from 'react';
import type { ApiClient } from '../api/client';
import { createBeaconLink, type BeaconEvent, type BeaconLink } from './beaconLink';
import { appStore, secureStore } from './keyStore';
import { beaconNative } from './nativeBeacon';

let instance: BeaconLink | null = null;
let lastLocation: { lat: number; lng: number } | null = null;
const listeners = new Set<(event: BeaconEvent) => void>();

export function setBeaconLocation(location: { lat: number; lng: number } | null) {
  if (location) lastLocation = location;
}

export function getBeaconLink(api: ApiClient, userId: () => string | null): BeaconLink | null {
  if (!beaconNative) return null;
  if (instance) return instance;
  const native = beaconNative;
  instance = createBeaconLink({
    native,
    api,
    store: appStore,
    secureStore,
    nowMs: () => Date.now(),
    location: () => lastLocation,
    userId,
    onEvent: (event) => listeners.forEach((l) => l(event)),
  });
  const link = instance;
  native.addListener('onEnvelope', (payload) => {
    if (typeof payload.envelopeBase64 === 'string') link.handleEnvelope(payload.envelopeBase64).catch(() => {});
  });
  setInterval(() => link.flushUploads().catch(() => {}), 10_000);
  link.relayModeOn().then((on) => (on ? link.setRelayMode(true) : undefined)).catch(() => {});
  return instance;
}

export function useBeaconStatus() {
  const [state, setState] = useState<{ broadcasting: boolean; lastEvent: string | null }>({ broadcasting: false, lastEvent: null });
  useEffect(() => {
    const listener = (event: BeaconEvent) =>
      setState((s) => ({
        broadcasting: event.type === 'sos_broadcasting' ? true : event.type === 'sos_stopped' ? false : s.broadcasting,
        lastEvent: event.type,
      }));
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  return state;
}
```

- [ ] **Step 2: Startup.** In `App.tsx` import `installBeaconPrng` from `./src/beacon/prng` and call it once at module scope. When a session is loaded or the user signs in, call `getBeaconLink(api, () => session.user.id)?.prepare().catch(() => {})` (find where the api client and session are created in `App.tsx`; place the call in the effect that runs after sign-in).

- [ ] **Step 3: `BeaconRelayCard.tsx`** (Setup screen toggle, opt-in, with battery note):

```tsx
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { ApiClient } from '../../api/client';
import { requestBeaconPermissions } from '../../beacon/permissions';
import { getBeaconLink } from '../../beacon/runtime';
import { Button, Note, Text } from '../ui';

export function BeaconRelayCard({ api, userId }: { api: ApiClient; userId: string | null }) {
  const link = getBeaconLink(api, () => userId);
  const [on, setOn] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    link?.relayModeOn().then(setOn).catch(() => {});
  }, [link]);

  if (!link) {
    return (
      <Note>Beacon Link relay needs the Android app build. It is not available here.</Note>
    );
  }

  async function toggle() {
    setError('');
    if (!on) {
      const permission = await requestBeaconPermissions();
      if (!permission.granted) {
        setError('Bluetooth permission is needed to relay. You can allow it in Android settings.');
        return;
      }
    }
    await link!.setRelayMode(!on);
    setOn(!on);
  }

  return (
    <View className="gap-3">
      <Text variant="h3">Beacon Link relay</Text>
      <Text variant="body" className="text-ink-2">
        Help people nearby with no signal. Your phone passes on encrypted SOS signals it cannot read. Uses some battery while on.
      </Text>
      <Button onPress={toggle}>{on ? 'Relay mode on. Tap to turn off' : 'Turn on relay mode'}</Button>
      {error ? <Text variant="small" className="text-invalid">{error}</Text> : null}
    </View>
  );
}
```

Check `src/components/ui/index.ts` for the exact exported names of `Button`, `Note` and `Text` and their props (variant names); adapt names if they differ and ledger it. Render `<BeaconRelayCard api={api} userId={...} />` as the last section of `SetupFormScreen`'s scroll content.

- [ ] **Step 4: Session triggers.** In `SessionScreen.tsx`:
  - Get `const beacon = getBeaconLink(api, () => user?.id ?? null);` and `const beaconStatus = useBeaconStatus();`.
  - Whenever `currentLocation` changes, call `setBeaconLocation(currentLocation)`.
  - Add an effect: when `offline?.elapsed` becomes `true`, run `requestBeaconPermissions().then((p) => p.granted && beacon?.startSos('codeword')).catch((e) => setError(message(e)))`.
  - In `holdComplete`'s `catch (e)`: if `isUnavailable(e)` and `beacon`, call `beacon.startSos('manual')` (after permissions) and set the note "No signal. Beacon Link is broadcasting your SOS to phones nearby." instead of showing the hold error.
  - Where the offline countdown's "I'm OK" / cancel is handled, also call `beacon?.cancelSos()`.
  - When `refreshStatus` sees `active_alert_id` while `beaconStatus.broadcasting`, call `beacon?.stopSos()` (the backend confirmed delivery).
  - Show one status line when `beaconStatus.broadcasting`: "Beacon Link active. Broadcasting your encrypted SOS nearby." using the existing note/text component in the countdown area.

- [ ] **Step 5: Verify.** `npm run typecheck` clean, `npm test` passes, `npx expo export --platform web` still succeeds (web must keep working with the adapters' web variants).

---

### Task 6: Laptop relay script (one-phone real test)

**Files:**
- Create: `scripts/beacon_laptop_relay.py`
- Create: `scripts/requirements-beacon-relay.txt`
- Test: `tests/tools/test_laptop_relay.py`

**Interfaces:**
- Consumes: `fixtures/beacon_envelope_vectors.json` (Task 1).
- Produces: `decode_envelope(data: bytes) -> tuple[bytes, list[dict]]` (trail entries `{"relay", "seen_at" (ISO), "lat", "lng"}`), `relay_path(trail, relay_id, now) -> list[dict]`, CLI `python scripts/beacon_laptop_relay.py --api http://127.0.0.1:8000 --email ... --password ...`.

- [ ] **Step 1: Failing test** `tests/tools/test_laptop_relay.py`:

```python
import base64
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("beacon_laptop_relay", ROOT / "scripts" / "beacon_laptop_relay.py")
relay = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(relay)

VECTORS = json.loads((ROOT / "fixtures" / "beacon_envelope_vectors.json").read_text())["vectors"]


@pytest.mark.parametrize("vector", VECTORS, ids=lambda v: v["name"])
def test_decodes_typescript_envelopes(vector):
    packet, trail = relay.decode_envelope(base64.b64decode(vector["envelope_b64"]))
    assert packet == base64.b64decode(vector["packet_b64"])
    assert [h["relay"] for h in trail] == [h["relayId"] for h in vector["trail"]]
    assert [h["lat"] for h in trail] == [h["lat"] for h in vector["trail"]]
    assert [h["seen_at"] for h in trail] == [
        datetime.fromtimestamp(h["seenAt"], timezone.utc).isoformat() for h in vector["trail"]
    ]


@pytest.mark.parametrize("data", [b"", b"\x00\x05\x01", b"\x00\x01\xaa\x01"])
def test_rejects_bad_envelopes(data):
    with pytest.raises(ValueError):
        relay.decode_envelope(data)


def test_relay_path_appends_the_laptop():
    now = datetime(2026, 9, 28, 10, 0, tzinfo=timezone.utc)
    path = relay.relay_path([{"relay": "a1b2c3d4", "seen_at": "x", "lat": None, "lng": None}], "deadbeef", now)
    assert path[-1] == {"relay": "deadbeef", "seen_at": now.isoformat(), "lat": None, "lng": None}
    assert len(path) == 2
```

- [ ] **Step 2: Run to verify failure:** `.venv/Scripts/python -m pytest tests/tools/test_laptop_relay.py -q` → FAIL (script missing).

- [ ] **Step 3: `scripts/beacon_laptop_relay.py`:**

```python
import argparse
import asyncio
import base64
import os
import struct
from datetime import datetime, timezone

SERVICE_UUID = "5e1e0000-5157-4c2b-9c1a-6b3e6e0a51a1"
PACKET_UUID = "5e1e0001-5157-4c2b-9c1a-6b3e6e0a51a1"
PRESENCE = "00000000"
UNKNOWN = 0x7FFF


def decode_envelope(data: bytes) -> tuple[bytes, list[dict]]:
    if len(data) < 3:
        raise ValueError("truncated envelope")
    (packet_length,) = struct.unpack_from(">H", data, 0)
    if len(data) < 3 + packet_length:
        raise ValueError("truncated envelope")
    packet = data[2:2 + packet_length]
    count = data[2 + packet_length]
    entries = data[3 + packet_length:]
    if len(entries) != count * 12:
        raise ValueError("trail length does not match")
    trail = []
    for i in range(count):
        relay_id, seen_at, lat, lng = struct.unpack_from(">4sIhh", entries, i * 12)
        trail.append({
            "relay": relay_id.hex(),
            "seen_at": datetime.fromtimestamp(seen_at, timezone.utc).isoformat(),
            "lat": None if lat == UNKNOWN else lat / 100,
            "lng": None if lng == UNKNOWN else lng / 100,
        })
    return packet, trail


def relay_path(trail: list[dict], relay_id: str, now: datetime) -> list[dict]:
    return [*trail, {"relay": relay_id, "seen_at": now.isoformat(), "lat": None, "lng": None}]


async def run(api: str, email: str, password: str) -> None:
    import httpx
    from bleak import BleakClient, BleakScanner

    async with httpx.AsyncClient(base_url=api, timeout=10) as http:
        login = await http.post("/api/auth/login", json={"email": email, "password": password})
        login.raise_for_status()
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        relay_id = os.urandom(4).hex()
        seen: set[str] = set()
        queue: asyncio.Queue = asyncio.Queue()

        def on_advert(device, advertisement):
            data = advertisement.service_data.get(SERVICE_UUID)
            if not data or len(data) < 4:
                return
            digest = data[:4].hex()
            if digest == PRESENCE or digest in seen:
                return
            seen.add(digest)
            print(f"found SOS hash {digest} from {device.address} rssi {advertisement.rssi}")
            queue.put_nowait((device, digest))

        print(f"laptop relay {relay_id} scanning for SilentSignal phones. Ctrl+C to stop.")
        async with BleakScanner(detection_callback=on_advert, service_uuids=[SERVICE_UUID]):
            while True:
                device, digest = await queue.get()
                try:
                    async with BleakClient(device, timeout=15) as client:
                        envelope = bytes(await client.read_gatt_char(PACKET_UUID))
                    packet, trail = decode_envelope(envelope)
                    body = {
                        "packet_b64": base64.b64encode(packet).decode(),
                        "relay_path": relay_path(trail, relay_id, datetime.now(timezone.utc)),
                    }
                    result = await http.post("/api/beacon/relay", json=body, headers=headers)
                    print(f"uploaded {digest}: HTTP {result.status_code} {result.json()}")
                except Exception as exc:
                    seen.discard(digest)
                    print(f"read or upload failed for {digest}: {exc}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Use this laptop as an online Beacon Link relay")
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--email", required=True)
    parser.add_argument("--password", required=True)
    args = parser.parse_args()
    asyncio.run(run(args.api, args.email, args.password))


if __name__ == "__main__":
    main()
```

`scripts/requirements-beacon-relay.txt`:

```
bleak
httpx
```

- [ ] **Step 4: Verify:** `.venv/Scripts/python -m pytest tests/tools/test_laptop_relay.py -q` → PASS (3 vectors + 3 bad + 1 path). Install the extras for the device test only: `.venv/Scripts/python -m pip install -r scripts/requirements-beacon-relay.txt`.

---

### Task 7: EAS build, device test with the laptop, docs

**Files:** `frontend/mobile/eas.json` (LAN IP), `frontend/mobile/README.md`, `docs/beacon-link-device-test.md`, `PROGRESS.md`, `TODO.md`, `CONTRACTS.md`, `docs/contract-edges.txt`, `docs/dependency-graph.md`.

- [ ] **Step 1: Build docs.** Add a "Beacon Link Android build" section to `frontend/mobile/README.md`: requires an Expo account; `npx eas-cli login`; `npx eas-cli init` (once, links the project); set the laptop LAN IP in `eas.json`; `npx eas-cli build -p android --profile preview`; install the APK from the build link; run the backend with `uvicorn user_backend.main:app --host 0.0.0.0 --port 8000` and allow it through the Windows firewall for the private network.

- [ ] **Step 2: Build (needs the user).** Ask the user to run `npx eas-cli login` and `npx eas-cli init` in `frontend/mobile` (interactive). Replace `CHANGE_ME_LAPTOP_LAN_IP` with the laptop's IPv4 from `ipconfig`. Run `npx eas-cli build -p android --profile preview --non-interactive`. If Kotlin fails to compile, read the Gradle error in the build log, fix the Kotlin, and rebuild; ledger each fix.

- [ ] **Step 3: One-phone test script** `docs/beacon-link-device-test.md` with these steps, then run them with the user:
  1. Phone: install the APK, sign in as the demo user while online, open the app once (this caches the backend key and registers the device). Verify one contact so an SMS can arrive (dry-run OTP `123456`, or turn off `SMS_DRY_RUN` for a real text).
  2. Laptop: backend running on `0.0.0.0:8000`; `python scripts/beacon_laptop_relay.py --email demo@silentsignal.dev --password demo-password-123`.
  3. Phone: airplane mode ON, Bluetooth ON. Start a walk, hold "notify circle" (or say the code word and let the 30 s offline countdown finish).
  4. Expect: the phone shows "Beacon Link active"; the laptop prints `found SOS hash ...` then `uploaded ...: HTTP 200 {'accepted': True, ...}`; `/alerts` in web-user shows a new alert with source Beacon Link and hop chain Sender → Uploader.
  5. Relay-mode check: turn airplane mode off, enable relay mode in Setup, confirm the persistent "SilentSignal Beacon Link active" notification, and that the laptop sees presence adverts (hash `00000000`) are ignored.
  6. Record results (pass/fail, hop count, time from hold to upload) in the doc.

- [ ] **Step 4: Docs and graph.** CONTRACTS.md §2.4: add the envelope layout, UUIDs and relay rules. `docs/contract-edges.txt`: `modules/beacon-link` Kotlin files are not nodes; add `frontend/mobile/src/beacon/nativeBeacon.ts frontend/mobile/src/beacon/envelope.ts P envelope bytes served by the Kotlin module` and `scripts/beacon_laptop_relay.py frontend/mobile/src/beacon/envelope.ts P envelope layout`. PROGRESS.md: a "Beacon Link: Phase 4 Android relay" section with results and limits (iOS not supported; Bluetooth range 10 to 30 m underground; needs nearby users with relay mode on; only tested with one phone plus a laptop so far). TODO.md: tick what passed of BL.4. Run `python scripts/dep_graph.py`, `npm test`, `npm run typecheck`, `pytest tests/tools tests/beacon -q`.
