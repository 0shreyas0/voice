# Beacon Link Plan 2: Web Visualization

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Beacon Link demo centrepiece in the user web app (an animated subway-station relay that ends in a real, signed test delivery, plus replay of real deliveries) and the hop chain on the user and admin alert pages.

**Architecture:** All scene logic (layout, relay path, timings, replay, chain parsing) is one pure, tested module `beaconSim.ts` that lives in `frontend/mobile/src/beacon/` and is copied verbatim into web-user and web-admin (a test keeps copies identical; mobile reuses it in Phase 4). The web-user page drives that model with a `requestAnimationFrame` clock and renders it as SVG with Framer Motion. At the moment the simulated packet "reaches internet", the page posts a genuine packet (built with the Plan 1 crypto) to `/api/beacon/relay`, so the ending is real.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind v4 + HeroUI, Framer Motion 12, lucide-react, tweetnacl + @noble/hashes (from Plan 1), node:test via tsx (mobile), Playwright MCP for end-to-end checks.

**Spec:** `docs/superpowers/specs/2026-09-28-beacon-link-design.md` (Phase 3 section). Plan 1 (done, merged): `docs/superpowers/plans/2026-09-28-beacon-link-plan-1-graph-crypto-backend.md`.

Paths are relative to the repo root `idh-proj/voice/`. Work on branch `feature/beacon-link-web`.

## Global Constraints

- Colors only from the locked Mellow Stealth tokens: sender = `anchor` (slate), relays and link = `accent` (teal), in transit = `route` (cobalt), delivered = `live` (emerald), neutrals `ink`, `ink-2`, `ink-3`, `hairline`, `surface`, `surface-muted`. No red, orange, amber, coral, rose or pink anywhere.
- The final node is labelled "Your circle". Never "112" or anything implying emergency services.
- The simulated scene is always labelled "Simulated relay". When the ending posts a real packet, the label reads "Simulated relay, real delivery".
- Honesty: the UI never claims SMS went out unless the backend reports dispatches; zero verified contacts is shown as "nobody was texted".
- Respect `prefers-reduced-motion`: no travelling dots or pulse rings; hops and steps appear in place with fades only.
- No new npm dependencies in web-user or web-admin (Framer Motion, lucide-react, tweetnacl, @noble/hashes are already installed).
- Do not add code comments (user preference). No em dashes or middots in UI strings or docs (user preference).
- Before writing Next.js code, read the relevant guide under `frontend/web-user/node_modules/next/dist/docs/` (the app's AGENTS.md requires it; Next 16 differs from older versions).
- Do not `git commit` unless the user asks.
- Demo test packets must never change a real alert (backend already answers `busy`).

## Review Focus

1. Backend unreachable or `BEACON_PRIVATE_KEY` missing: the demo still plays as a simulation and the last step says "Simulation only" with the reason, never "Delivered". Check in Task 7 Step 5.
2. The signed-in user has no verified contacts (the seeded demo user's Priya is unverified): the last step says nobody was texted. Check in Task 7 Step 3.
3. "I'm safe" pressed before the packet reaches internet: no SOS is uploaded, a cancel is recorded, and the user's alert count does not change. Check in Task 7 Step 4.
4. Phone-width screen (390 px): scene scales, controls wrap, no horizontal page scroll. Check in Task 7 Step 6.
5. Reduced motion: no pulse rings or travelling dot, the run still completes. Check in Task 7 Step 7.

---

### Task 0: Baseline

**Files:** none.

- [ ] **Step 1: Mobile baseline**

Run in `frontend/mobile`: `npm test` and `npm run typecheck`
Expected: 75/75 pass, `tsc` clean (Plan 1 end state).

- [ ] **Step 2: Web baselines**

Run in `frontend/web-user`: `npx tsc --noEmit` then `npm run build`
Run in `frontend/web-admin`: `npm install` (first time only), `npx tsc --noEmit`, `npm run build`
Expected: record whether each build passes today. Later tasks are compared against this, not against an assumed clean state.

---

### Task 1: Pure scene model and hop-count helper (shared)

**Files:**
- Modify: `frontend/mobile/src/beacon/packet.ts` (add `withHopCount`)
- Modify: `frontend/mobile/src/beacon/packet.test.ts`
- Create: `frontend/mobile/src/beacon/beaconSim.ts`
- Test: `frontend/mobile/src/beacon/beaconSim.test.ts`
- Modify: `frontend/mobile/src/beacon/copies.test.ts`
- Create (verbatim copies): `frontend/web-user/src/beacon/packet.ts` (overwrite), `frontend/web-user/src/beacon/beaconSim.ts`, `frontend/web-admin/src/beacon/beaconSim.ts`

**Interfaces:**
- Produces in `packet.ts`: `withHopCount(packet: Uint8Array, hopCount: number): Uint8Array`.
- Produces in `beaconSim.ts`: `SCENE`, `BLE_RANGE`, `MIN_HELPERS`, `MAX_HELPERS`, `DEMO_ORIGIN`, types `SimNodeKind`, `SimNode`, `SimHop`, `SimEventKind`, `SimEvent`, `SimRun`, `TimelineState`, `RelayHopOut`, `DeliveryInput`, `ChainStep`, `BeaconChain`; functions `mulberry32(seed)`, `rssiAt(distance)`, `planScene(helpers, seed): SimNode[]`, `choosePath(nodes): string[]`, `buildRun(nodes, path, { speed?, hopMs? }): SimRun`, `simulate(helpers, seed, speed?): SimRun`, `timelineAt(run, t): TimelineState`, `nodeVisibleAt(run, nodeId, t): boolean`, `hopProgressAt(hop, t): number`, `headerHopCount(run): number`, `relayPathFor(run, startedAtMs, origin?): RelayHopOut[]`, `replayRun(delivery, speed?): { run: SimRun; realHopSeconds: (number | null)[] }`, `chainFromBreakdown(breakdown: unknown): BeaconChain | null`, `hexPreview(bytes, count?): string`.

- [ ] **Step 1: Failing test for `withHopCount`**

Append to `frontend/mobile/src/beacon/packet.test.ts` inside the `describe('beacon packet', ...)` block, and add `withHopCount` to its import list from `./packet`:

```ts
  it('sets hop_count on a copy without touching anything else', () => {
    const original = encodePacket(header, new Uint8Array([1, 2, 3]));
    const bumped = withHopCount(original, 4);
    assert.equal(bumped[23], 4);
    assert.equal(original[23], 2);
    assert.deepEqual(bumped.slice(0, 23), original.slice(0, 23));
    assert.deepEqual(bumped.slice(24), original.slice(24));
    assert.throws(() => withHopCount(original, 256), PacketError);
    assert.throws(() => withHopCount(original, -1), PacketError);
  });
```

- [ ] **Step 2: Failing tests for the scene model**

`frontend/mobile/src/beacon/beaconSim.test.ts`:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BLE_RANGE, MAX_HELPERS, MIN_HELPERS, buildRun, chainFromBreakdown, choosePath, headerHopCount, hexPreview,
  hopProgressAt, mulberry32, nodeVisibleAt, planScene, relayPathFor, replayRun, rssiAt, simulate, timelineAt,
  type SimNode,
} from './beaconSim';

const dist = (a: SimNode, b: SimNode) => Math.hypot(a.x - b.x, a.y - b.y);

describe('beaconSim', () => {
  it('mulberry32 is deterministic and in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const x = a();
      assert.equal(x, b());
      assert.ok(x >= 0 && x < 1);
    }
  });

  it('rssi falls with distance and stays in range', () => {
    assert.equal(rssiAt(0), -40);
    assert.ok(rssiAt(300) < rssiAt(100));
    assert.equal(rssiAt(100000), -100);
  });

  it('plans a deterministic scene with clamped helper count and one uplink', () => {
    assert.deepEqual(planScene(5, 7), planScene(5, 7));
    for (const [asked, expected] of [[1, MIN_HELPERS], [20, MAX_HELPERS], [5, 5]] as const) {
      const relays = planScene(asked, 3).filter((n) => n.kind === 'relay');
      assert.equal(relays.length, expected);
      assert.equal(relays.filter((n) => n.online).length, 1);
      assert.ok(relays.every((n) => /^[0-9a-f]{8}$/.test(n.relayId ?? '')));
    }
    const kinds = new Set(planScene(4, 1).map((n) => n.kind));
    assert.deepEqual([...kinds].sort(), ['bystander', 'circle', 'relay', 'sender', 'tower']);
  });

  it('always finds a relay path within Bluetooth range', () => {
    for (let helpers = MIN_HELPERS; helpers <= MAX_HELPERS; helpers++) {
      for (let seed = 1; seed <= 200; seed++) {
        const nodes = planScene(helpers, seed);
        const path = choosePath(nodes);
        const byId = new Map(nodes.map((n) => [n.id, n]));
        assert.equal(path[0], 'sender');
        assert.deepEqual(path.slice(-2), ['tower', 'circle']);
        const phones = path.slice(0, -2).map((id) => byId.get(id)!);
        assert.ok(phones.every((n) => n.kind === 'sender' || n.kind === 'relay'));
        assert.ok(phones[phones.length - 1].online);
        for (let i = 1; i < phones.length; i++) assert.ok(dist(phones[i - 1], phones[i]) <= BLE_RANGE);
      }
    }
  });

  it('builds ordered events that end with delivery', () => {
    const run = simulate(5, 11);
    const times = run.events.map((e) => e.at);
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.equal(run.events[0].kind, 'broadcast');
    const last = run.events[run.events.length - 1];
    assert.equal(last.kind, 'delivered');
    assert.equal(last.at, run.duration);
    const relayed = run.events.filter((e) => e.kind === 'relayed').map((e) => e.hops);
    assert.deepEqual(relayed, Array.from({ length: run.hopCount }, (_, i) => i + 1));
    const internet = run.events.find((e) => e.kind === 'reached_internet')!;
    assert.ok(internet.at >= run.events.filter((e) => e.kind === 'relayed').pop()!.at);
    assert.equal(run.path.length, run.hopCount + 3);
  });

  it('speed scales the whole run', () => {
    const slow = simulate(5, 11, 1);
    const fast = simulate(5, 11, 2);
    assert.ok(Math.abs(fast.duration - slow.duration / 2) <= slow.hops.length + 20);
  });

  it('reports timeline state over time', () => {
    const run = simulate(4, 2);
    assert.deepEqual(timelineAt(run, 0), { broadcastAt: 0, relayed: null, internetAt: null, deliveredAt: null });
    const end = timelineAt(run, run.duration);
    assert.equal(end.relayed?.hops, run.hopCount);
    assert.ok(end.internetAt !== null && end.deliveredAt === run.duration);
    const firstRelay = run.events.find((e) => e.kind === 'discovered')!;
    assert.equal(nodeVisibleAt(run, firstRelay.nodeId, firstRelay.at - 1), false);
    assert.equal(nodeVisibleAt(run, firstRelay.nodeId, firstRelay.at), true);
    assert.equal(nodeVisibleAt(run, 'sender', 0), true);
  });

  it('computes hop progress', () => {
    const hop = { from: 'a', to: 'b', depart: 100, arrive: 300 };
    assert.equal(hopProgressAt(hop, 50), 0);
    assert.equal(hopProgressAt(hop, 200), 0.5);
    assert.equal(hopProgressAt(hop, 900), 1);
  });

  it('builds the relay path the uploader would send', () => {
    const run = simulate(6, 5);
    const path = relayPathFor(run, Date.UTC(2026, 8, 28, 10, 0, 0));
    assert.equal(path.length, run.hopCount);
    assert.equal(headerHopCount(run), run.hopCount - 1);
    const seen = path.map((h) => Date.parse(h.seen_at));
    assert.deepEqual(seen, [...seen].sort((a, b) => a - b));
    for (const hop of path) {
      assert.match(hop.relay, /^[0-9a-f]{8}$/);
      assert.equal(hop.lat, Math.round((hop.lat ?? 0) * 100) / 100);
      assert.equal(hop.lng, Math.round((hop.lng ?? 0) * 100) / 100);
    }
  });

  it('replays a real delivery with real hop gaps', () => {
    const { run, realHopSeconds } = replayRun({
      hop_count: 1,
      relay_path: [
        { relay: 'aaaa1111', seen_at: '2026-09-28T10:00:04.000Z' },
        { relay: 'bbbb2222', seen_at: '2026-09-28T10:00:10.500Z' },
      ],
      packet_created_at: '2026-09-28T10:00:00.000Z',
      received_at: '2026-09-28T10:00:11.000Z',
    });
    assert.deepEqual(realHopSeconds, [4, 6.5]);
    assert.equal(run.hopCount, 2);
    assert.deepEqual(run.path, ['sender', 'relay-1', 'relay-2', 'tower', 'circle']);
    assert.equal(run.hops[0].arrive - run.hops[0].depart, 3000);
    const gap = replayRun({ hop_count: 0, relay_path: [{ relay: 'x', seen_at: null }], packet_created_at: 'bad', received_at: 'bad' });
    assert.deepEqual(gap.realHopSeconds, [null]);
    const empty = replayRun({ hop_count: 0, relay_path: [], packet_created_at: '2026-09-28T10:00:00Z', received_at: '2026-09-28T10:00:02Z' });
    assert.equal(empty.run.hopCount, 1);
  });

  it('parses the hop chain from an alert breakdown', () => {
    assert.equal(chainFromBreakdown(null), null);
    assert.equal(chainFromBreakdown({ source: 'fusion' }), null);
    const chain = chainFromBreakdown({
      source: 'beacon_link',
      beacon: {
        hop_count: 1,
        packet_created_at: '2026-09-28T10:00:00Z',
        received_at: '2026-09-28T10:00:09Z',
        relay_path: [
          { relay: 'aaaa1111', seen_at: '2026-09-28T10:00:03Z' },
          'junk',
          { relay: 'bbbb2222', seen_at: '2026-09-28T10:00:08Z' },
        ],
      },
    })!;
    assert.equal(chain.hopCount, 1);
    assert.deepEqual(chain.steps.map((s) => s.kind), ['sender', 'relay', 'uploader', 'server']);
    assert.deepEqual(chain.steps.map((s) => s.secondsFromPrevious), [null, 3, 5, 1]);
    assert.equal(chain.steps[1].relayId, 'aaaa1111');
    const bare = chainFromBreakdown({ source: 'beacon_link', beacon: {} })!;
    assert.deepEqual(bare.steps.map((s) => s.kind), ['sender', 'server']);
  });

  it('formats a hex preview', () => {
    assert.equal(hexPreview(new Uint8Array([0, 15, 255])), '00 0f ff');
    assert.equal(hexPreview(new Uint8Array(40).fill(1), 4), '01 01 01 01 …');
  });
});
```

Add `'beaconSim.ts'` handling to `frontend/mobile/src/beacon/copies.test.ts` by replacing its body with:

```ts
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const COPIES: Array<[string, string]> = [
  ['packet.ts', '../web-user/src/beacon'],
  ['crypto.ts', '../web-user/src/beacon'],
  ['beaconSim.ts', '../web-user/src/beacon'],
  ['beaconSim.ts', '../web-admin/src/beacon'],
];

describe('beacon copies', () => {
  for (const [file, folder] of COPIES) {
    it(`${file} is identical in ${folder}`, () => {
      const mobile = readFileSync(path.resolve(process.cwd(), 'src/beacon', file), 'utf8');
      const copy = readFileSync(path.resolve(process.cwd(), folder, file), 'utf8');
      assert.equal(copy, mobile);
    });
  }
});
```

- [ ] **Step 3: Run to verify they fail**

Run in `frontend/mobile`: `npx tsx --test src/beacon/packet.test.ts src/beacon/beaconSim.test.ts src/beacon/copies.test.ts`
Expected: FAIL: `withHopCount` is not exported, `./beaconSim` not found, copies missing.

- [ ] **Step 4: Add `withHopCount` to `packet.ts`**

Append to `frontend/mobile/src/beacon/packet.ts`:

```ts
export function withHopCount(packet: Uint8Array, hopCount: number): Uint8Array {
  if (!Number.isInteger(hopCount) || hopCount < 0 || hopCount > 255) throw new PacketError('hop_count must be 0..255');
  const out = packet.slice();
  out[23] = hopCount;
  return out;
}
```

- [ ] **Step 5: Write `frontend/mobile/src/beacon/beaconSim.ts`**

```ts
export type SimNodeKind = 'sender' | 'relay' | 'bystander' | 'tower' | 'circle';

export interface SimNode {
  id: string;
  kind: SimNodeKind;
  x: number;
  y: number;
  rssi: number | null;
  online: boolean;
  relayId: string | null;
}

export interface SimHop {
  from: string;
  to: string;
  depart: number;
  arrive: number;
}

export type SimEventKind = 'broadcast' | 'discovered' | 'relayed' | 'reached_internet' | 'delivered';

export interface SimEvent {
  at: number;
  kind: SimEventKind;
  nodeId: string;
  hops: number;
}

export interface SimRun {
  nodes: SimNode[];
  path: string[];
  hops: SimHop[];
  events: SimEvent[];
  duration: number;
  hopCount: number;
}

export interface TimelineState {
  broadcastAt: number;
  relayed: { at: number; hops: number } | null;
  internetAt: number | null;
  deliveredAt: number | null;
}

export interface RelayHopOut {
  relay: string;
  seen_at: string;
  lat: number | null;
  lng: number | null;
}

export interface DeliveryInput {
  hop_count: number;
  relay_path: { relay: string; seen_at: string | null }[];
  packet_created_at: string;
  received_at: string;
}

export interface ChainStep {
  key: string;
  kind: 'sender' | 'relay' | 'uploader' | 'server';
  label: string;
  relayId: string | null;
  secondsFromPrevious: number | null;
}

export interface BeaconChain {
  hopCount: number;
  steps: ChainStep[];
}

type Point = { x: number; y: number };

export const SCENE = { width: 1000, height: 620, streetY: 120, signalY: 150, concourseY: 330, platformY: 540 } as const;
export const BLE_RANGE = 340;
export const MIN_HELPERS = 3;
export const MAX_HELPERS = 8;
export const DEMO_ORIGIN = { lat: 18.9398, lng: 72.8355 };

const SENDER: Point = { x: 150, y: 515 };
const UPLINK: Point = { x: 700, y: 100 };
const TOWER: Point = { x: 800, y: 56 };
const CIRCLE: Point = { x: 930, y: 56 };
const CORRIDOR: Point[] = [SENDER, { x: 320, y: 515 }, { x: 440, y: 318 }, { x: 590, y: 318 }, UPLINK];
const BYSTANDERS: Point[] = [{ x: 470, y: 515 }, { x: 780, y: 305 }, { x: 880, y: 305 }, { x: 560, y: 95 }];
const JITTER = 18;

const DISCOVERY_START = 400;
const DISCOVERY_STEP = 160;
const FIRST_DEPART = 1800;
const HOP_MS = 1500;
const UPLINK_MS = 700;
const CIRCLE_MS = 900;
const INTERNET_PAUSE = 350;
const REPLAY_MIN_MS = 700;
const REPLAY_MAX_MS = 3000;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function rssiAt(d: number): number {
  return Math.max(-100, Math.min(-35, Math.round(-40 - d * 0.07)));
}

function pointAlong(t: number): Point {
  const lengths = CORRIDOR.slice(1).map((p, i) => distance(CORRIDOR[i], p));
  let remaining = t * lengths.reduce((sum, l) => sum + l, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) {
      const f = lengths[i] === 0 ? 0 : Math.min(1, remaining / lengths[i]);
      return { x: CORRIDOR[i].x + (CORRIDOR[i + 1].x - CORRIDOR[i].x) * f, y: CORRIDOR[i].y + (CORRIDOR[i + 1].y - CORRIDOR[i].y) * f };
    }
    remaining -= lengths[i];
  }
  return UPLINK;
}

function hex4(rand: () => number): string {
  return Array.from({ length: 4 }, () => Math.floor(rand() * 256).toString(16).padStart(2, '0')).join('');
}

function landmark(id: 'tower' | 'circle', p: Point): SimNode {
  return { id, kind: id, x: p.x, y: p.y, rssi: null, online: true, relayId: null };
}

export function planScene(helpers: number, seed: number): SimNode[] {
  const count = Math.max(MIN_HELPERS, Math.min(MAX_HELPERS, Math.round(helpers)));
  const rand = mulberry32(seed);
  const nodes: SimNode[] = [{ id: 'sender', kind: 'sender', ...SENDER, rssi: null, online: false, relayId: null }];
  for (let i = 1; i <= count; i++) {
    const last = i === count;
    const base = last ? UPLINK : pointAlong(i / count);
    const jitter = last ? 0 : JITTER;
    const x = Math.round(base.x + (rand() * 2 - 1) * jitter);
    const y = Math.round(base.y + (rand() * 2 - 1) * jitter);
    nodes.push({ id: `relay-${i}`, kind: 'relay', x, y, rssi: rssiAt(distance(SENDER, { x, y })), online: last, relayId: hex4(rand) });
  }
  BYSTANDERS.forEach((p, i) => nodes.push({ id: `bystander-${i + 1}`, kind: 'bystander', ...p, rssi: null, online: false, relayId: null }));
  nodes.push(landmark('tower', TOWER), landmark('circle', CIRCLE));
  return nodes;
}

export function choosePath(nodes: SimNode[]): string[] {
  const phones = nodes.filter((n) => n.kind === 'sender' || n.kind === 'relay');
  const byId = new Map(phones.map((n) => [n.id, n]));
  const previous = new Map<string, string | null>([['sender', null]]);
  const queue = ['sender'];
  while (queue.length) {
    const id = queue.shift() as string;
    const node = byId.get(id) as SimNode;
    if (node.online) {
      const path: string[] = [];
      for (let at: string | null = id; at; at = previous.get(at) ?? null) path.unshift(at);
      return [...path, 'tower', 'circle'];
    }
    const neighbours = phones
      .filter((n) => !previous.has(n.id) && distance(node, n) <= BLE_RANGE)
      .sort((a, b) => distance(node, a) - distance(node, b));
    for (const n of neighbours) {
      previous.set(n.id, id);
      queue.push(n.id);
    }
  }
  throw new Error('no relay path to a phone with signal');
}

export function buildRun(nodes: SimNode[], path: string[], options: { speed?: number; hopMs?: number[] } = {}): SimRun {
  const speed = options.speed && options.speed > 0 ? options.speed : 1;
  const scale = (ms: number) => Math.round(ms / speed);
  const sender = nodes.find((n) => n.kind === 'sender') as SimNode;
  const events: SimEvent[] = [{ at: 0, kind: 'broadcast', nodeId: 'sender', hops: 0 }];
  nodes
    .filter((n) => n.kind === 'relay')
    .sort((a, b) => distance(sender, a) - distance(sender, b))
    .forEach((n, i) => events.push({ at: scale(DISCOVERY_START + i * DISCOVERY_STEP), kind: 'discovered', nodeId: n.id, hops: 0 }));
  const phoneEdges = path.indexOf('tower') - 1;
  const hops: SimHop[] = [];
  let clock = scale(FIRST_DEPART);
  for (let i = 0; i < path.length - 1; i++) {
    const phoneEdge = i < phoneEdges;
    const base = phoneEdge ? (options.hopMs?.[i] ?? HOP_MS) : path[i + 1] === 'tower' ? UPLINK_MS : CIRCLE_MS;
    const length = scale(base);
    hops.push({ from: path[i], to: path[i + 1], depart: clock, arrive: clock + length });
    clock += length;
    if (phoneEdge) {
      events.push({ at: clock, kind: 'relayed', nodeId: path[i + 1], hops: i + 1 });
      if (i === phoneEdges - 1) {
        clock += scale(INTERNET_PAUSE);
        events.push({ at: clock, kind: 'reached_internet', nodeId: path[i + 1], hops: i + 1 });
      }
    }
  }
  events.push({ at: clock, kind: 'delivered', nodeId: 'circle', hops: phoneEdges });
  events.sort((a, b) => a.at - b.at);
  return { nodes, path, hops, events, duration: clock, hopCount: phoneEdges };
}

export function simulate(helpers: number, seed: number, speed = 1): SimRun {
  const nodes = planScene(helpers, seed);
  return buildRun(nodes, choosePath(nodes), { speed });
}

export function timelineAt(run: SimRun, t: number): TimelineState {
  const past = run.events.filter((e) => e.at <= t);
  const relayed = past.filter((e) => e.kind === 'relayed').pop();
  return {
    broadcastAt: 0,
    relayed: relayed ? { at: relayed.at, hops: relayed.hops } : null,
    internetAt: past.find((e) => e.kind === 'reached_internet')?.at ?? null,
    deliveredAt: past.find((e) => e.kind === 'delivered')?.at ?? null,
  };
}

export function nodeVisibleAt(run: SimRun, nodeId: string, t: number): boolean {
  const discovered = run.events.find((e) => e.kind === 'discovered' && e.nodeId === nodeId);
  return discovered ? discovered.at <= t : true;
}

export function hopProgressAt(hop: SimHop, t: number): number {
  if (t <= hop.depart) return 0;
  if (t >= hop.arrive) return 1;
  return (t - hop.depart) / (hop.arrive - hop.depart);
}

export function headerHopCount(run: SimRun): number {
  return Math.max(0, run.hopCount - 1);
}

export function relayPathFor(run: SimRun, startedAtMs: number, origin = DEMO_ORIGIN): RelayHopOut[] {
  const byId = new Map(run.nodes.map((n) => [n.id, n]));
  return run.hops
    .filter((h) => byId.get(h.to)?.kind === 'relay')
    .map((h) => {
      const node = byId.get(h.to) as SimNode;
      return {
        relay: node.relayId ?? '',
        seen_at: new Date(startedAtMs + h.arrive).toISOString(),
        lat: round2(origin.lat + (SENDER.y - node.y) * 0.00001),
        lng: round2(origin.lng + (node.x - SENDER.x) * 0.00001),
      };
    });
}

export function replayRun(delivery: DeliveryInput, speed = 1): { run: SimRun; realHopSeconds: (number | null)[] } {
  const relays = delivery.relay_path.length ? delivery.relay_path : [{ relay: 'uploader', seen_at: delivery.received_at }];
  const nodes: SimNode[] = [{ id: 'sender', kind: 'sender', ...SENDER, rssi: null, online: false, relayId: null }];
  relays.forEach((hop, i) => {
    const last = i === relays.length - 1;
    const p = last ? UPLINK : pointAlong((i + 1) / relays.length);
    nodes.push({ id: `relay-${i + 1}`, kind: 'relay', x: Math.round(p.x), y: Math.round(p.y), rssi: null, online: last, relayId: hop.relay || null });
  });
  nodes.push(landmark('tower', TOWER), landmark('circle', CIRCLE));
  const path = ['sender', ...relays.map((_, i) => `relay-${i + 1}`), 'tower', 'circle'];
  const times = [Date.parse(delivery.packet_created_at), ...relays.map((h) => (h.seen_at ? Date.parse(h.seen_at) : NaN))];
  const realHopSeconds = relays.map((_, i) => {
    const gap = times[i + 1] - times[i];
    return Number.isFinite(gap) && gap >= 0 ? Math.round(gap / 100) / 10 : null;
  });
  const hopMs = realHopSeconds.map((s) => (s === null ? HOP_MS : Math.min(REPLAY_MAX_MS, Math.max(REPLAY_MIN_MS, s * 1000))));
  return { run: buildRun(nodes, path, { speed, hopMs }), realHopSeconds };
}

function secondsBetween(a: number, b: number): number | null {
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Math.round((b - a) / 100) / 10 : null;
}

export function chainFromBreakdown(breakdown: unknown): BeaconChain | null {
  if (!breakdown || typeof breakdown !== 'object') return null;
  const b = breakdown as Record<string, unknown>;
  if (b.source !== 'beacon_link' || !b.beacon || typeof b.beacon !== 'object') return null;
  const beacon = b.beacon as Record<string, unknown>;
  const hops = Array.isArray(beacon.relay_path)
    ? beacon.relay_path.filter((h): h is Record<string, unknown> => !!h && typeof h === 'object')
    : [];
  const created = typeof beacon.packet_created_at === 'string' ? Date.parse(beacon.packet_created_at) : NaN;
  const received = typeof beacon.received_at === 'string' ? Date.parse(beacon.received_at) : NaN;
  const seen = hops.map((h) => (typeof h.seen_at === 'string' ? Date.parse(h.seen_at) : NaN));
  const steps: ChainStep[] = [{ key: 'sender', kind: 'sender', label: 'Sender', relayId: null, secondsFromPrevious: null }];
  hops.forEach((h, i) => {
    const last = i === hops.length - 1;
    steps.push({
      key: `hop-${i + 1}`,
      kind: last ? 'uploader' : 'relay',
      label: last ? 'Uploader' : `Relay ${i + 1}`,
      relayId: typeof h.relay === 'string' && h.relay ? h.relay : null,
      secondsFromPrevious: secondsBetween(i === 0 ? created : seen[i - 1], seen[i]),
    });
  });
  steps.push({
    key: 'server',
    kind: 'server',
    label: 'SilentSignal',
    relayId: null,
    secondsFromPrevious: secondsBetween(hops.length ? seen[hops.length - 1] : created, received),
  });
  const hopCount = typeof beacon.hop_count === 'number' ? beacon.hop_count : Math.max(0, hops.length - 1);
  return { hopCount, steps };
}

export function hexPreview(bytes: Uint8Array, count = 36): string {
  const shown = Array.from(bytes.slice(0, count), (b) => b.toString(16).padStart(2, '0')).join(' ');
  return bytes.length > count ? `${shown} …` : shown;
}
```

- [ ] **Step 6: Copy the shared files**

Copy byte-for-byte: `frontend/mobile/src/beacon/packet.ts` → `frontend/web-user/src/beacon/packet.ts`; `frontend/mobile/src/beacon/beaconSim.ts` → `frontend/web-user/src/beacon/beaconSim.ts` and `frontend/web-admin/src/beacon/beaconSim.ts` (create the folder).

- [ ] **Step 7: Run to verify they pass**

Run in `frontend/mobile`: `npm test` and `npm run typecheck`
Expected: all pass (75 + 1 packet + 12 sim + 2 new copy checks), `tsc` clean. If `always finds a relay path` fails for some seed, the geometry is wrong: do not raise `BLE_RANGE` above 360 or lower `JITTER` below 10 without a ledger ruling.
Run in `frontend/web-user` and `frontend/web-admin`: `npx tsc --noEmit`
Expected: clean.

---

### Task 2: Web-user API and real-packet demo helpers

**Files:**
- Modify: `frontend/web-user/src/api.ts`
- Create: `frontend/web-user/src/beacon/demo.ts`
- Modify: `docs/contract-edges.txt`

**Interfaces:**
- Consumes: Plan 1 `crypto.ts` (`buildPacket`, `generateDeviceKey`, `DeviceKey`), `packet.ts` (`fromBase64`, `toBase64`, `toHex`, `withHopCount`), Task 1 `RelayHopOut`.
- Produces in `api.ts`: types `BeaconRelayHop`, `BeaconRelayResponse`, `BeaconDelivery`, `BeaconInfo`; `ConfidenceBreakdown.source?`, `ConfidenceBreakdown.beacon?`; `api.beaconPublicKey()`, `api.registerBeaconDevice(deviceId, publicKeyB64)`, `api.relayBeacon(packetB64, relayPath)`, `api.alertBeacon(alertId)`.
- Produces in `demo.ts`: `interface DemoPacket { device: DeviceKey; backendKey: Uint8Array; userId: string; alertId: string; packet: Uint8Array }`, `prepareDemoPacket(userId, location): Promise<DemoPacket>`, `cancelPacketFor(demo): Uint8Array`, `uploadThroughRelays(packet, hopCount, relayPath): Promise<BeaconRelayResponse>`, `countTexts(alertId, attempts?): Promise<number>`.

- [ ] **Step 1: Extend `api.ts`**

In `ConfidenceBreakdown`, before `[key: string]: unknown;`, add:

```ts
  source?: string;
  beacon?: BeaconInfo;
```

After the `ProtectionStatus` interface add:

```ts
export interface BeaconRelayHop {
  relay: string;
  seen_at: string | null;
  lat: number | null;
  lng: number | null;
}

export interface BeaconInfo {
  hop_count: number;
  relay_path: BeaconRelayHop[];
  packet_created_at: string;
  received_at: string;
  battery?: number | null;
}

export interface BeaconRelayResponse {
  accepted: boolean;
  duplicate: boolean;
  reason: string;
  alert_event_id: string | null;
}

export interface BeaconDelivery {
  msg_id: string;
  packet_type: 'sos' | 'cancel';
  hop_count: number;
  relay_path: BeaconRelayHop[];
  packet_created_at: string;
  received_at: string;
}
```

At the end of the `api` object add:

```ts
  beaconPublicKey: () => request<{ public_key: string; version: number }>('GET', '/api/beacon/public-key', { auth: false }),
  registerBeaconDevice: (deviceId: string, publicKey: string) =>
    request<{ device_id: string; public_key: string }>('POST', '/api/beacon/devices', {
      body: { device_id: deviceId, public_key: publicKey },
    }),
  relayBeacon: (packetB64: string, relayPath: BeaconRelayHop[]) =>
    request<BeaconRelayResponse>('POST', '/api/beacon/relay', { body: { packet_b64: packetB64, relay_path: relayPath } }),
  alertBeacon: (alertId: string) => request<BeaconDelivery[]>('GET', `/api/alerts/${id(alertId)}/beacon`),
```

- [ ] **Step 2: Write `frontend/web-user/src/beacon/demo.ts`**

```ts
import nacl from 'tweetnacl';
import { api, type BeaconRelayResponse } from '@/api';
import { buildPacket, generateDeviceKey, type DeviceKey } from './crypto';
import { fromBase64, toBase64, toHex, withHopCount } from './packet';
import type { RelayHopOut } from './beaconSim';

export interface DemoPacket {
  device: DeviceKey;
  backendKey: Uint8Array;
  userId: string;
  alertId: string;
  packet: Uint8Array;
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

export async function prepareDemoPacket(userId: string, location: { lat: number; lng: number } | null): Promise<DemoPacket> {
  const { public_key } = await api.beaconPublicKey();
  const backendKey = fromBase64(public_key);
  const device = generateDeviceKey(`web-demo-${toHex(nacl.randomBytes(6))}`);
  await api.registerBeaconDevice(device.deviceId, toBase64(device.publicKey));
  const now = Math.floor(Date.now() / 1000);
  const alertId = crypto.randomUUID();
  const { packet } = buildPacket({
    type: 'sos',
    device,
    userId,
    alertId,
    reason: 'manual',
    location: location ? { lat: round6(location.lat), lng: round6(location.lng), accuracy: null, fixAt: now } : null,
    test: true,
    backendPublicKey: backendKey,
    now,
  });
  return { device, backendKey, userId, alertId, packet };
}

export function cancelPacketFor(demo: DemoPacket): Uint8Array {
  return buildPacket({
    type: 'cancel',
    device: demo.device,
    userId: demo.userId,
    alertId: demo.alertId,
    test: true,
    backendPublicKey: demo.backendKey,
  }).packet;
}

export function uploadThroughRelays(packet: Uint8Array, hopCount: number, relayPath: RelayHopOut[]): Promise<BeaconRelayResponse> {
  return api.relayBeacon(toBase64(withHopCount(packet, hopCount)), relayPath);
}

export async function countTexts(alertId: string, attempts = 5): Promise<number> {
  for (let i = 0; i < attempts; i++) {
    const detail = await api.getAlert(alertId);
    if (detail.dispatches.length > 0 || i === attempts - 1) return detail.dispatches.length;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return 0;
}
```

- [ ] **Step 3: Contract edge and typecheck**

Append to `docs/contract-edges.txt`:

```
frontend/web-user/src/api.ts user_backend/routes/beacon.py R /api/beacon/*, /api/alerts/{id}/beacon
frontend/web-user/src/beacon/beaconSim.ts frontend/mobile/src/beacon/beaconSim.ts P verbatim copy
frontend/web-admin/src/beacon/beaconSim.ts frontend/mobile/src/beacon/beaconSim.ts P verbatim copy
user_backend/routes/beacon.py frontend/mobile/src/beacon/beaconSim.ts P relay_path shape built by relayPathFor
```

Run in `frontend/web-user`: `npx tsc --noEmit`
Expected: clean.

---

### Task 3: Scene, timeline and clock components

**Files:**
- Create: `frontend/web-user/src/components/beacon/useSimClock.ts`
- Create: `frontend/web-user/src/components/beacon/StationScene.tsx`
- Create: `frontend/web-user/src/components/beacon/BeaconTimeline.tsx`

**Interfaces:**
- Consumes: Task 1 (`SCENE`, `SimRun`, `SimNode`, `hopProgressAt`, `nodeVisibleAt`, `timelineAt`).
- Produces: `useSimClock(duration): { time, running, play(from?), stop(), reset(), jumpTo(t) }`; `StationScene` default export with props `{ run: SimRun; time: number; cipherHex: string | null; showCipher: boolean; cancelled: boolean; label: string }`; `BeaconTimeline` default export with props `{ run: SimRun; time: number; startedAt: number | null; outcome: DeliveryOutcome | null; cancelled: boolean; hopSeconds?: (number | null)[] }` and exported type `DeliveryOutcome`.

Before writing: load the `frontend-design:frontend-design` skill once and apply it to polish spacing and motion inside these components, staying within the Global Constraints (tokens, labels, reduced motion). Do not change props or exported names.

- [ ] **Step 1: `useSimClock.ts`**

```ts
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export function useSimClock(duration: number) {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const frame = useRef<number | null>(null);
  const startedAt = useRef(0);
  const offset = useRef(0);
  const durationRef = useRef(duration);
  durationRef.current = duration;

  const cancel = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  const tick = useCallback((now: number) => {
    const t = Math.min(durationRef.current, offset.current + now - startedAt.current);
    setTime(t);
    if (t >= durationRef.current) {
      frame.current = null;
      setRunning(false);
      return;
    }
    frame.current = requestAnimationFrame(tick);
  }, []);

  const play = useCallback((from = 0) => {
    cancel();
    offset.current = from;
    startedAt.current = performance.now();
    setTime(from);
    setRunning(true);
    frame.current = requestAnimationFrame(tick);
  }, [tick]);

  const stop = useCallback(() => {
    cancel();
    setRunning(false);
  }, []);

  const reset = useCallback(() => {
    cancel();
    setRunning(false);
    setTime(0);
  }, []);

  const jumpTo = useCallback((t: number) => {
    cancel();
    setRunning(false);
    setTime(t);
  }, []);

  useEffect(() => cancel, []);

  return { time, running, play, stop, reset, jumpTo };
}
```

- [ ] **Step 2: `StationScene.tsx`**

```tsx
'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Lock, RadioTower, Smartphone, Users } from 'lucide-react';
import { SCENE, hopProgressAt, nodeVisibleAt, timelineAt, type SimNode, type SimRun } from '@/beacon/beaconSim';

interface StationSceneProps {
  run: SimRun;
  time: number;
  cipherHex: string | null;
  showCipher: boolean;
  cancelled: boolean;
  label: string;
}

type Point = { x: number; y: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Stairs({ from, to, steps }: { from: Point; to: Point; steps: number }) {
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = lerp(from.x, to.x, i / steps);
    const y = lerp(from.y, to.y, i / steps);
    const nextX = i < steps ? lerp(from.x, to.x, (i + 1) / steps) : x;
    points.push(`${x},${y}`, `${nextX},${y}`);
  }
  return <polyline points={points.join(' ')} className="fill-none stroke-hairline-strong" strokeWidth={3} strokeLinejoin="round" />;
}

function Backdrop() {
  return (
    <g aria-hidden="true">
      <rect x={0} y={0} width={SCENE.width} height={SCENE.streetY} className="fill-surface" />
      <rect x={0} y={SCENE.streetY} width={SCENE.width} height={SCENE.height - SCENE.streetY} className="fill-surface-muted" />
      <line x1={0} x2={SCENE.width} y1={SCENE.streetY} y2={SCENE.streetY} className="stroke-hairline-strong" strokeWidth={2} />
      <text x={24} y={100} className="fill-ink-3 font-mono text-[13px] tracking-[0.08em]">STREET</text>
      <line x1={0} x2={SCENE.width} y1={SCENE.signalY} y2={SCENE.signalY} className="stroke-ink-3" strokeDasharray="6 8" strokeWidth={1.5} />
      <text x={24} y={SCENE.signalY + 20} className="fill-ink-3 text-[13px]">Mobile signal ends here</text>
      <Stairs from={{ x: 690, y: SCENE.streetY }} to={{ x: 590, y: SCENE.concourseY }} steps={9} />
      <rect x={380} y={SCENE.concourseY} width={580} height={12} rx={4} className="fill-hairline-strong" />
      <text x={820} y={SCENE.concourseY + 36} className="fill-ink-3 font-mono text-[13px] tracking-[0.08em]">CONCOURSE</text>
      <Stairs from={{ x: 440, y: SCENE.concourseY + 12 }} to={{ x: 330, y: SCENE.platformY }} steps={9} />
      <rect x={40} y={SCENE.platformY} width={520} height={14} rx={4} className="fill-hairline-strong" />
      <text x={48} y={SCENE.platformY + 44} className="fill-ink-3 font-mono text-[13px] tracking-[0.08em]">PLATFORM 2</text>
      <line x1={40} x2={980} y1={588} y2={588} className="stroke-hairline-strong" strokeWidth={2} />
      <line x1={40} x2={980} y1={600} y2={600} className="stroke-hairline-strong" strokeWidth={2} />
    </g>
  );
}

function RelayNode({ node, visible, uplinkLit, onPath }: { node: SimNode; visible: boolean; uplinkLit: boolean; onPath: boolean }) {
  return (
    <motion.g
      initial={false}
      animate={{ opacity: visible ? 1 : 0, scale: visible ? 1 : 0.4 }}
      transition={{ type: 'spring', stiffness: 260, damping: 18 }}
      style={{ transformOrigin: `${node.x}px ${node.y}px` }}
    >
      {uplinkLit && <circle cx={node.x} cy={node.y} r={18} className="fill-none stroke-live" strokeWidth={2} />}
      <circle cx={node.x} cy={node.y} r={onPath ? 11 : 9} className="fill-accent" />
      <circle cx={node.x} cy={node.y} r={3.5} className="fill-surface" />
      {node.rssi !== null && (
        <text x={node.x} y={node.y + 28} textAnchor="middle" className="fill-ink-2 font-mono text-[11px]">
          {node.rssi} dBm
        </text>
      )}
      {node.online && (
        <text x={node.x} y={node.y - 20} textAnchor="middle" className="fill-ink-2 text-[12px]">
          {uplinkLit ? 'Uploader' : 'Has signal'}
        </text>
      )}
    </motion.g>
  );
}

export default function StationScene({ run, time, cipherHex, showCipher, cancelled, label }: StationSceneProps) {
  const reduce = useReducedMotion();
  const byId = new Map(run.nodes.map((n) => [n.id, n]));
  const state = timelineAt(run, time);
  const onPath = new Set(run.path);
  const broadcasting = !cancelled && state.deliveredAt === null;
  const phoneHops = run.hops.filter((h) => h.to !== 'tower' && h.to !== 'circle');
  const activePhoneHop = phoneHops.find((h) => time > h.depart && time < h.arrive) ?? phoneHops.filter((h) => time >= h.arrive).pop();
  const firstRelay = byId.get(run.path[1]);
  const tower = byId.get('tower') as SimNode;
  const circle = byId.get('circle') as SimNode;
  const sender = byId.get('sender') as SimNode;
  const towerLit = state.internetAt !== null && !cancelled;
  const delivered = state.deliveredAt !== null && !cancelled;
  const summary = cancelled
    ? 'Cancelled. The alert was not sent.'
    : delivered
      ? `Delivered to your circle after ${run.hopCount} Bluetooth hops.`
      : state.relayed
        ? `Relayed ${state.relayed.hops} of ${run.hopCount} hops.`
        : 'Broadcasting from your phone.';

  return (
    <figure className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${SCENE.width} ${SCENE.height}`} role="img" aria-label={`${label}. ${summary}`} className="h-auto w-full rounded-medium border border-hairline">
        <defs>
          <filter id="beacon-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <Backdrop />

        {run.hops.map((hop) => {
          const p = hopProgressAt(hop, time);
          if (p <= 0 || (reduce && p < 1)) return null;
          const a = byId.get(hop.from) as SimNode;
          const b = byId.get(hop.to) as SimNode;
          const end = { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) };
          const tone = cancelled ? 'stroke-ink-3' : hop.to === 'tower' || hop.to === 'circle' ? 'stroke-live' : 'stroke-route';
          return (
            <g key={`${hop.from}-${hop.to}`}>
              <motion.line
                x1={a.x} y1={a.y} x2={end.x} y2={end.y}
                className={tone} strokeWidth={3.5} strokeLinecap="round" strokeDasharray="1 9"
                initial={reduce ? { opacity: 0 } : false} animate={{ opacity: 1 }}
              />
              {!reduce && p < 1 && !cancelled && (
                <circle cx={end.x} cy={end.y} r={6} className={hop.to === 'tower' || hop.to === 'circle' ? 'fill-live' : 'fill-route'} filter="url(#beacon-glow)" />
              )}
            </g>
          );
        })}

        {activePhoneHop && !cancelled && (() => {
          const a = byId.get(activePhoneHop.from) as SimNode;
          const b = byId.get(activePhoneHop.to) as SimNode;
          const p = hopProgressAt(activePhoneHop, time);
          const mid = { x: lerp(a.x, lerp(a.x, b.x, p), 0.5), y: lerp(a.y, lerp(a.y, b.y, p), 0.5) };
          return (
            <g transform={`translate(${mid.x - 13} ${mid.y - 13})`}>
              <title>Encrypted. Relays can&apos;t read this.</title>
              <rect width={26} height={26} rx={8} className="fill-surface stroke-route" strokeWidth={1.5} />
              <Lock x={6} y={6} width={14} height={14} className="text-route" />
            </g>
          );
        })()}

        {run.nodes.filter((n) => n.kind === 'bystander').map((n) => (
          <circle key={n.id} cx={n.x} cy={n.y} r={7} className="fill-surface stroke-ink-3" strokeWidth={1.5} />
        ))}

        {run.nodes.filter((n) => n.kind === 'relay').map((n) => (
          <RelayNode key={n.id} node={n} visible={nodeVisibleAt(run, n.id, time)} uplinkLit={n.online && towerLit} onPath={onPath.has(n.id)} />
        ))}

        <g>
          {broadcasting && !reduce && [0, 1, 2].map((i) => (
            <motion.circle
              key={i}
              cx={sender.x}
              cy={sender.y}
              className="fill-none stroke-anchor"
              strokeWidth={1.5}
              initial={{ r: 16, opacity: 0.45 }}
              animate={{ r: 150, opacity: 0 }}
              transition={{ duration: 2.8, repeat: Infinity, delay: i * 0.93, ease: 'easeOut' }}
            />
          ))}
          <circle cx={sender.x} cy={sender.y} r={17} className="fill-anchor" />
          <Smartphone x={sender.x - 8} y={sender.y - 8} width={16} height={16} className="text-anchor-ink" />
          <text x={sender.x} y={sender.y + 36} textAnchor="middle" className="fill-ink text-[13px] font-medium">You</text>
          <text x={sender.x} y={sender.y + 52} textAnchor="middle" className="fill-ink-3 text-[11px]">No signal</text>
        </g>

        <g>
          <motion.circle
            cx={tower.x} cy={tower.y} r={26}
            className="fill-live"
            initial={false}
            animate={{ opacity: towerLit ? 0.16 : 0 }}
          />
          <RadioTower x={tower.x - 17} y={tower.y - 17} width={34} height={34} className={towerLit ? 'text-live' : 'text-ink-3'} />
        </g>

        <g>
          <rect x={circle.x - 58} y={circle.y - 20} width={116} height={40} rx={20}
            className={delivered ? 'fill-surface stroke-live' : 'fill-surface stroke-hairline-strong'} strokeWidth={delivered ? 2 : 1.5} />
          <Users x={circle.x - 46} y={circle.y - 9} width={18} height={18} className={delivered ? 'text-live' : 'text-ink-3'} />
          <text x={circle.x - 22} y={circle.y + 5} className={delivered ? 'fill-ink text-[13px] font-medium' : 'fill-ink-2 text-[13px]'}>Your circle</text>
        </g>

        {showCipher && cipherHex && firstRelay && (() => {
          const x = Math.min(firstRelay.x + 18, SCENE.width - 300);
          const y = Math.max(firstRelay.y - 130, SCENE.signalY + 30);
          const lines = cipherHex.split(' ').reduce<string[][]>((rows, byte, i) => {
            if (i % 12 === 0) rows.push([]);
            rows[rows.length - 1].push(byte);
            return rows;
          }, []).slice(0, 3);
          return (
            <motion.g initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <rect x={x} y={y} width={284} height={112} rx={12} className="fill-surface stroke-hairline-strong" strokeWidth={1.5} />
              <text x={x + 14} y={y + 24} className="fill-ink-2 text-[11px] font-medium tracking-[0.06em]">WHAT THIS RELAY SEES</text>
              {lines.map((row, i) => (
                <text key={i} x={x + 14} y={y + 46 + i * 16} className="fill-ink font-mono text-[11px]">{row.join(' ')}</text>
              ))}
              <text x={x + 14} y={y + 100} className="fill-ink-3 text-[11px]">Sealed for SilentSignal&apos;s server only</text>
            </motion.g>
          );
        })()}
      </svg>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-ink-2">
        <span className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-anchor" />Your phone</span>
        <span className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-accent" />SilentSignal helper</span>
        <span className="flex items-center gap-2"><span className="size-2.5 rounded-full border border-ink-3" />Phone without SilentSignal</span>
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-route" />Encrypted packet</span>
        <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-live" />Over the internet</span>
      </figcaption>
    </figure>
  );
}
```

- [ ] **Step 3: `BeaconTimeline.tsx`**

```tsx
'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { timelineAt, type SimRun } from '@/beacon/beaconSim';
import { cx } from '@/components/ui/cx';

export type DeliveryOutcome =
  | { kind: 'delivered'; alertId: string; texted: number }
  | { kind: 'busy' }
  | { kind: 'rejected'; detail: string }
  | { kind: 'simulated'; detail: string }
  | { kind: 'cancelled'; detail: string }
  | { kind: 'replay' };

interface BeaconTimelineProps {
  run: SimRun;
  time: number;
  startedAt: number | null;
  outcome: DeliveryOutcome | null;
  cancelled: boolean;
  hopSeconds?: (number | null)[];
}

type StepState = 'done' | 'active' | 'waiting';

function clockLabel(startedAt: number | null, offset: number | null): string {
  if (startedAt === null || offset === null) return '';
  const d = new Date(startedAt + offset);
  return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.${Math.floor(d.getMilliseconds() / 100)}`;
}

function deliveredDetail(outcome: DeliveryOutcome | null): string {
  if (!outcome) return "Waiting for SilentSignal's server";
  switch (outcome.kind) {
    case 'delivered':
      return outcome.texted > 0
        ? `Test SMS sent to ${outcome.texted} verified contact${outcome.texted === 1 ? '' : 's'}`
        : 'No verified contacts yet, so nobody was texted. Verify a contact to see a real SMS.';
    case 'busy':
      return 'You already have an alert in progress. The demo left it untouched.';
    case 'rejected':
      return `The server refused the packet: ${outcome.detail}`;
    case 'simulated':
      return `Simulation only. ${outcome.detail}`;
    case 'cancelled':
      return outcome.detail;
    case 'replay':
      return 'SilentSignal texted your verified contacts';
  }
}

export default function BeaconTimeline({ run, time, startedAt, outcome, cancelled, hopSeconds }: BeaconTimelineProps) {
  const reduce = useReducedMotion();
  const state = timelineAt(run, time);
  const hops = state.relayed?.hops ?? 0;
  const realGaps = hopSeconds?.filter((s): s is number => s !== null);
  const steps: { key: string; title: string; detail: string; at: number | null; state: StepState }[] = [
    {
      key: 'broadcast',
      title: 'Broadcasting',
      detail: cancelled ? 'Stopped' : 'Your phone sends an encrypted SOS over Bluetooth',
      at: 0,
      state: state.relayed || cancelled ? 'done' : 'active',
    },
    {
      key: 'relayed',
      title: hops ? `Relayed, ${hops} hop${hops === 1 ? '' : 's'}` : 'Relayed',
      detail: realGaps && realGaps.length
        ? `Real hop times: ${realGaps.map((s) => `${s} s`).join(', ')}`
        : 'Nearby SilentSignal phones pass it on without being able to read it',
      at: state.relayed?.at ?? null,
      state: state.internetAt !== null ? 'done' : state.relayed ? 'active' : 'waiting',
    },
    {
      key: 'internet',
      title: 'Reached internet',
      detail: 'A phone with signal uploaded it; the server decrypted and verified it',
      at: state.internetAt,
      state: state.deliveredAt !== null ? 'done' : state.internetAt !== null ? 'active' : 'waiting',
    },
    {
      key: 'delivered',
      title: outcome?.kind === 'delivered' || outcome?.kind === 'replay' ? 'Delivered to your circle' : 'Delivery',
      detail: deliveredDetail(outcome),
      at: state.deliveredAt,
      state: state.deliveredAt !== null ? 'done' : 'waiting',
    },
  ];
  const visible = cancelled ? steps.slice(0, 1) : steps;

  return (
    <ol className="flex flex-col" aria-live="polite">
      {visible.map((step, i) => (
        <motion.li
          key={step.key}
          initial={false}
          animate={{ opacity: step.state === 'waiting' ? 0.45 : 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.35 }}
          className="relative flex gap-3 pb-5 last:pb-0"
        >
          {i < visible.length - 1 && <span aria-hidden="true" className="absolute top-5 left-[9px] h-full w-px bg-hairline-strong" />}
          <span
            aria-hidden="true"
            className={cx(
              'relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2',
              step.state === 'done' && 'border-live bg-live',
              step.state === 'active' && 'border-route bg-surface',
              step.state === 'waiting' && 'border-hairline-strong bg-surface',
            )}
          >
            {step.state === 'active' && <span className="size-2 rounded-full bg-route" />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-medium font-medium text-ink">{step.title}</span>
              <span className="font-mono text-small text-ink-3">{step.state !== 'waiting' ? clockLabel(startedAt, step.at) : ''}</span>
            </div>
            <span className="text-small text-ink-2">{step.detail}</span>
          </div>
        </motion.li>
      ))}
      {cancelled && outcome?.kind === 'cancelled' && (
        <li className="mt-3 text-small text-ink-2">{outcome.detail}</li>
      )}
    </ol>
  );
}
```

- [ ] **Step 4: Typecheck**

Run in `frontend/web-user`: `npx tsc --noEmit`
Expected: clean. If `lucide-react` icons reject `x`/`y` props in types, wrap each icon in `<g transform={`translate(${x} ${y})`}>` with `width`/`height` only, and ledger the ruling.

---

### Task 4: The `/beacon` page (live demo) and navigation

**Files:**
- Create: `frontend/web-user/src/app/(dashboard)/beacon/page.tsx`
- Modify: `frontend/web-user/src/app/(dashboard)/shell.tsx`

**Interfaces:**
- Consumes: Tasks 1 to 3; `useAuth()` (`session.user.id`), `useCurrentLocation()` (`{lat, lng} | null`), UI kit `Button`, `Card`, `CardBody`, `CardHeader`, `Chip`, `Notice`, `PageHeader`, `Tabs`, `Tab`.
- Produces: route `/beacon` with tabs `demo` and `replay`; `RealDeliveries` is added in Task 5 (this task renders a placeholder-free empty panel for `replay` that Task 5 replaces).

- [ ] **Step 1: Read the Next.js docs for client pages**

Read `frontend/web-user/node_modules/next/dist/docs/` entries for App Router pages and `'use client'`. Confirm a client component page in `app/(dashboard)/beacon/page.tsx` needs nothing beyond `'use client'` and a default export.

- [ ] **Step 2: Add the nav item**

In `shell.tsx`: add `RadioTower` to the `lucide-react` import; insert into `NAV` after the Contacts entry:

```ts
  { href: '/beacon', label: 'Beacon Link', short: 'Beacon', icon: RadioTower },
```

and change the mobile bottom nav class `grid-cols-4` to `grid-cols-5`.

- [ ] **Step 3: Write the page**

`frontend/web-user/src/app/(dashboard)/beacon/page.tsx`:

```tsx
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import NextLink from 'next/link';
import { Eye, EyeOff, Play, RotateCcw, Shuffle } from 'lucide-react';
import { errorMessage } from '@/api';
import { useAuth } from '@/auth';
import { headerHopCount, hexPreview, relayPathFor, simulate, timelineAt } from '@/beacon/beaconSim';
import { cancelPacketFor, countTexts, prepareDemoPacket, uploadThroughRelays, type DemoPacket } from '@/beacon/demo';
import BeaconTimeline, { type DeliveryOutcome } from '@/components/beacon/BeaconTimeline';
import StationScene from '@/components/beacon/StationScene';
import { useSimClock } from '@/components/beacon/useSimClock';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { PageHeader } from '@/components/ui/page-header';
import { Tab, Tabs } from '@/components/ui/tabs';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import RealDeliveries from './RealDeliveries';

type Phase = 'idle' | 'preparing' | 'running' | 'delivered' | 'cancelled';

function LiveDemo() {
  const { session } = useAuth();
  const location = useCurrentLocation();
  const [helpers, setHelpers] = useState(5);
  const [speed, setSpeed] = useState(1);
  const [seed, setSeed] = useState(1);
  const run = useMemo(() => simulate(helpers, seed, speed), [helpers, seed, speed]);
  const clock = useSimClock(run.duration);
  const [phase, setPhase] = useState<Phase>('idle');
  const [showCipher, setShowCipher] = useState(false);
  const [demo, setDemo] = useState<DemoPacket | null>(null);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<DeliveryOutcome | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const uploaded = useRef(false);
  const state = timelineAt(run, clock.time);
  const busy = phase === 'preparing' || phase === 'running';

  async function start() {
    clock.reset();
    uploaded.current = false;
    setOutcome(null);
    setPrepError(null);
    setDemo(null);
    setPhase('preparing');
    let packet: DemoPacket | null = null;
    if (session) {
      try {
        packet = await prepareDemoPacket(session.user.id, location);
      } catch (err) {
        setPrepError(errorMessage(err));
      }
    }
    setDemo(packet);
    setStartedAt(Date.now());
    setPhase('running');
    clock.play(0);
  }

  function resetDemo() {
    clock.reset();
    setPhase('idle');
    setOutcome(null);
    setDemo(null);
    setStartedAt(null);
  }

  async function imSafe() {
    clock.stop();
    setPhase('cancelled');
    if (!demo) {
      setOutcome({ kind: 'cancelled', detail: 'Cancelled before it reached anyone. Nothing was sent.' });
      return;
    }
    try {
      const res = await uploadThroughRelays(cancelPacketFor(demo), 0, []);
      setOutcome({
        kind: 'cancelled',
        detail: res.reason === 'already_dispatched'
          ? 'Too late to cancel: your circle had already been texted.'
          : 'Cancelled before it reached anyone. The server recorded your cancel, so this SOS can never fire.',
      });
    } catch (err) {
      setOutcome({ kind: 'cancelled', detail: `Cancelled on this phone. The cancel could not be sent yet: ${errorMessage(err)}` });
    }
  }

  useEffect(() => {
    if (phase !== 'running' || uploaded.current || state.internetAt === null) return;
    uploaded.current = true;
    if (!demo) {
      setOutcome({ kind: 'simulated', detail: prepError ?? 'Sign in to send a real test packet.' });
      return;
    }
    uploadThroughRelays(demo.packet, headerHopCount(run), relayPathFor(run, startedAt ?? Date.now()))
      .then(async (res) => {
        if (!res.accepted) {
          setOutcome({ kind: 'rejected', detail: res.reason });
          return;
        }
        if (res.reason === 'busy' || !res.alert_event_id) {
          setOutcome({ kind: 'busy' });
          return;
        }
        const texted = await countTexts(res.alert_event_id);
        setOutcome({ kind: 'delivered', alertId: res.alert_event_id, texted });
      })
      .catch((err) => setOutcome({ kind: 'rejected', detail: errorMessage(err) }));
  }, [phase, state.internetAt, demo, run, startedAt, prepError]);

  useEffect(() => {
    if (phase === 'running' && state.deliveredAt !== null) setPhase('delivered');
  }, [phase, state.deliveredAt]);

  const statusChip = phase === 'cancelled'
    ? <Chip tone="neutral">Cancelled</Chip>
    : phase === 'delivered'
      ? <Chip tone="accent">Delivered</Chip>
      : phase === 'running' && state.internetAt === null
        ? <Chip tone="route">No network, Beacon Link active</Chip>
        : phase === 'running'
          ? <Chip tone="accent">Reached internet</Chip>
          : <Chip tone="neutral">Ready</Chip>;
  const label = demo ? 'Simulated relay, real delivery' : 'Simulated relay';
  const cipherHex = demo ? hexPreview(demo.packet.slice(24)) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8">
      <Card as="section" aria-labelledby="scene-title">
        <CardHeader
          titleId="scene-title"
          eyebrow="Platform 2, no signal"
          title="Someone is following you underground"
          actions={<>{statusChip}<Chip tone="outline">{label}</Chip></>}
        />
        <CardBody className="flex flex-col gap-4">
          <StationScene run={run} time={clock.time} cipherHex={cipherHex} showCipher={showCipher} cancelled={phase === 'cancelled'} label={label} />
          <div className="flex flex-wrap items-center gap-3">
            {phase === 'idle' || phase === 'delivered' || phase === 'cancelled' ? (
              <Button tone="primary" startContent={<Play aria-hidden="true" className="size-4" />} onPress={start}>
                {phase === 'idle' ? 'Start Beacon Link' : 'Run again'}
              </Button>
            ) : (
              <Button tone="anchor" isDisabled={phase === 'preparing' || state.internetAt !== null} onPress={imSafe}>
                {state.internetAt !== null ? 'Already sent' : "I'm safe"}
              </Button>
            )}
            <Button tone="ghost" isDisabled={busy} startContent={<RotateCcw aria-hidden="true" className="size-4" />} onPress={resetDemo}>
              Reset
            </Button>
            <Button tone="ghost" isDisabled={busy} startContent={<Shuffle aria-hidden="true" className="size-4" />} onPress={() => setSeed((s) => s + 1)}>
              New layout
            </Button>
            <Button
              tone="route"
              aria-pressed={showCipher}
              startContent={showCipher ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
              isDisabled={!cipherHex}
              onPress={() => setShowCipher((v) => !v)}
            >
              What a relay sees
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-small text-ink-2">
            <label className="flex items-center gap-3">
              <span>Helpers nearby: <span className="font-mono text-ink">{helpers}</span></span>
              <input
                type="range" min={3} max={8} value={helpers} disabled={busy}
                onChange={(e) => setHelpers(Number(e.target.value))}
                className="accent-[var(--ss-accent)]"
              />
            </label>
            <div className="flex items-center gap-2" role="group" aria-label="Speed">
              {[1, 2].map((s) => (
                <Button key={s} size="sm" tone={speed === s ? 'secondary' : 'ghost'} isDisabled={busy} aria-pressed={speed === s} onPress={() => setSpeed(s)}>
                  {s}x
                </Button>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-6">
        <Card as="section" aria-labelledby="timeline-title">
          <CardHeader titleId="timeline-title" eyebrow="What happens" title="Timeline" />
          <CardBody>
            <BeaconTimeline run={run} time={clock.time} startedAt={startedAt} outcome={outcome} cancelled={phase === 'cancelled'} />
            {outcome?.kind === 'delivered' && (
              <NextLink href={`/alerts/${outcome.alertId}`} className="mt-4 inline-block text-small font-medium text-route">
                Open the test alert
              </NextLink>
            )}
          </CardBody>
        </Card>

        <Card as="section" aria-labelledby="how-title">
          <CardHeader titleId="how-title" eyebrow="How it works" title="Private by design" />
          <CardBody className="flex flex-col gap-3 text-small text-ink-2">
            <p>Your SOS is sealed for SilentSignal&apos;s server and signed by your phone. Helpers carry it without seeing who sent it or where you are.</p>
            <p>It only works if phones nearby have SilentSignal with relaying turned on. Bluetooth reaches roughly 10 to 30 metres underground.</p>
            <p>This page simulates the phones. When the packet reaches internet, a real signed test packet goes to the server, so the ending is real.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export default function BeaconPage() {
  const [tab, setTab] = useState<'demo' | 'replay'>('demo');
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        eyebrow="Offline relay"
        title="Beacon Link"
        description="No signal? Your phone passes an encrypted SOS to nearby SilentSignal phones until one of them can reach the internet."
      />
      <div className="max-w-sm">
        <Tabs aria-label="Beacon Link views" selectedKey={tab} onSelectionChange={(key) => setTab(key as 'demo' | 'replay')}>
          <Tab key="demo" title="Live demo" />
          <Tab key="replay" title="Real deliveries" />
        </Tabs>
      </div>
      {tab === 'demo' ? <LiveDemo /> : <RealDeliveries />}
    </div>
  );
}
```

For this task only, create `frontend/web-user/src/app/(dashboard)/beacon/RealDeliveries.tsx` with the full Task 5 Step 1 content right away (it has no dependency on later tasks), so the page compiles.

- [ ] **Step 4: Build**

Run in `frontend/web-user`: `npx tsc --noEmit` then `npm run build`
Expected: both succeed and the build output lists `/beacon`.

---

### Task 5: Real deliveries replay and user alert-detail chain

**Files:**
- Create: `frontend/web-user/src/app/(dashboard)/beacon/RealDeliveries.tsx` (if not already created in Task 4)
- Create: `frontend/web-user/src/components/beacon/BeaconChain.tsx`
- Modify: `frontend/web-user/src/app/(dashboard)/alerts/[id]/page.tsx`

**Interfaces:**
- Consumes: `api.listAlerts`, `api.alertBeacon`, Task 1 `replayRun`, `chainFromBreakdown`, Task 3 components.
- Produces: `BeaconChain` default export with props `{ breakdown: unknown }` (renders nothing when not a beacon alert).

- [ ] **Step 1: `RealDeliveries.tsx`**

```tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { api, errorMessage, type Alert, type BeaconDelivery } from '@/api';
import { replayRun } from '@/beacon/beaconSim';
import BeaconTimeline from '@/components/beacon/BeaconTimeline';
import StationScene from '@/components/beacon/StationScene';
import { useSimClock } from '@/components/beacon/useSimClock';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { cx } from '@/components/ui/cx';
import { formatDateTime } from '@/format';

function Replay({ delivery }: { delivery: BeaconDelivery }) {
  const { run, realHopSeconds } = useMemo(() => replayRun(delivery), [delivery]);
  const clock = useSimClock(run.duration);
  const startedAt = Date.parse(delivery.packet_created_at);
  useEffect(() => {
    clock.play(0);
  }, [run]);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8">
      <Card as="section" aria-labelledby="replay-title">
        <CardHeader
          titleId="replay-title"
          eyebrow="Replay"
          title={`${delivery.hop_count + 1} Bluetooth hop${delivery.hop_count === 0 ? '' : 's'}`}
          actions={<Chip tone="outline">Positions illustrative, timings real</Chip>}
        />
        <CardBody className="flex flex-col gap-4">
          <StationScene run={run} time={clock.time} cipherHex={null} showCipher={false} cancelled={false} label="Replay of a real delivery" />
          <div>
            <Button tone="secondary" startContent={<Play aria-hidden="true" className="size-4" />} onPress={() => clock.play(0)}>
              Replay
            </Button>
          </div>
        </CardBody>
      </Card>
      <Card as="section" aria-labelledby="replay-timeline-title">
        <CardHeader titleId="replay-timeline-title" eyebrow="What happened" title="Timeline" />
        <CardBody>
          <BeaconTimeline
            run={run}
            time={clock.time}
            startedAt={Number.isFinite(startedAt) ? startedAt : null}
            outcome={{ kind: 'replay' }}
            cancelled={false}
            hopSeconds={realHopSeconds}
          />
        </CardBody>
      </Card>
    </div>
  );
}

export default function RealDeliveries() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<BeaconDelivery | null>(null);

  useEffect(() => {
    api
      .listAlerts({ limit: 100 })
      .then((page) => {
        const beacon = page.items.filter((a) => a.confidence_breakdown?.source === 'beacon_link');
        setAlerts(beacon);
        if (beacon[0]) setSelected(beacon[0].id);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setDelivery(null);
    api
      .alertBeacon(selected)
      .then((rows) => setDelivery(rows.find((r) => r.packet_type === 'sos') ?? null))
      .catch((err) => setError(errorMessage(err)));
  }, [selected]);

  if (error) return <Notice tone="sand" title="Couldn't load deliveries">{error}</Notice>;
  if (!alerts) return <Loading label="Loading deliveries" rows={3} />;
  if (alerts.length === 0) {
    return (
      <Notice tone="neutral" title="No Beacon Link deliveries yet">
        Run the live demo once. It sends a real test packet, which shows up here as a test alert.
      </Notice>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="list" aria-label="Beacon Link alerts">
        {alerts.map((a) => (
          <button
            key={a.id}
            type="button"
            role="listitem"
            aria-pressed={selected === a.id}
            onClick={() => setSelected(a.id)}
            className={cx(
              'flex items-center gap-2 rounded-full border px-3 py-1.5 text-small transition-colors duration-200 ease-calm',
              selected === a.id ? 'border-route bg-route-soft text-ink' : 'border-hairline bg-surface text-ink-2 hover:bg-surface-muted',
            )}
          >
            <span className="font-mono">{formatDateTime(a.triggered_at)}</span>
            {a.is_test && <span className="text-ink-3">Test</span>}
          </button>
        ))}
      </div>
      {delivery ? <Replay delivery={delivery} /> : <Loading label="Loading hop path" rows={2} />}
    </div>
  );
}
```

- [ ] **Step 2: `BeaconChain.tsx`**

```tsx
'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Cloud, Radio, Smartphone, Upload } from 'lucide-react';
import { chainFromBreakdown, type ChainStep } from '@/beacon/beaconSim';
import { Card, CardBody, CardHeader } from '@/components/ui/card';

const ICONS: Record<ChainStep['kind'], typeof Smartphone> = { sender: Smartphone, relay: Radio, uploader: Upload, server: Cloud };
const TONES: Record<ChainStep['kind'], string> = {
  sender: 'bg-anchor text-anchor-ink',
  relay: 'bg-accent text-on-accent',
  uploader: 'bg-accent text-on-accent',
  server: 'bg-live text-white',
};

export default function BeaconChain({ breakdown }: { breakdown: unknown }) {
  const reduce = useReducedMotion();
  const chain = chainFromBreakdown(breakdown);
  if (!chain) return null;
  return (
    <Card as="section" aria-labelledby="beacon-chain-title">
      <CardHeader
        titleId="beacon-chain-title"
        eyebrow="Beacon Link"
        title="How this alert reached us"
        description={`Relayed over Bluetooth with ${chain.hopCount} relay hop${chain.hopCount === 1 ? '' : 's'} before a phone with signal uploaded it.`}
      />
      <CardBody>
        <ol className="flex items-start gap-0 overflow-x-auto pb-2">
          {chain.steps.map((step, i) => {
            const Icon = ICONS[step.kind];
            return (
              <motion.li
                key={step.key}
                initial={reduce ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: reduce ? 0 : i * 0.15, duration: 0.3 }}
                className="flex shrink-0 items-start"
              >
                {i > 0 && (
                  <div className="mt-4 flex w-20 flex-col items-center gap-1">
                    <span className="h-0 w-full border-t-2 border-dotted border-route" />
                    <span className="font-mono text-tiny text-ink-3">
                      {step.secondsFromPrevious !== null ? `+${step.secondsFromPrevious} s` : ''}
                    </span>
                  </div>
                )}
                <div className="flex w-24 flex-col items-center gap-1.5 text-center">
                  <span className={`grid size-9 place-items-center rounded-full ${TONES[step.kind]}`}>
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="text-small font-medium text-ink">{step.label}</span>
                  {step.relayId && <span className="font-mono text-tiny text-ink-3">{step.relayId}</span>}
                </div>
              </motion.li>
            );
          })}
        </ol>
      </CardBody>
    </Card>
  );
}
```

- [ ] **Step 3: Show the chain on the user alert detail page**

In `frontend/web-user/src/app/(dashboard)/alerts/[id]/page.tsx`: add `import BeaconChain from '@/components/beacon/BeaconChain';` and insert `<BeaconChain breakdown={alert.confidence_breakdown} />` directly before the `<Card as="section" aria-labelledby="dispatch-title">` element.

- [ ] **Step 4: Build**

Run in `frontend/web-user`: `npx tsc --noEmit` then `npm run build`
Expected: both succeed.

---

### Task 6: Admin hop chain

**Files:**
- Create: `frontend/web-admin/src/components/domain/BeaconChain.tsx`
- Modify: `frontend/web-admin/src/app/(dashboard)/alerts/[id]/page.tsx`

**Interfaces:**
- Consumes: `frontend/web-admin/src/beacon/beaconSim.ts` (`chainFromBreakdown`, `ChainStep`), admin `Panel`.
- Produces: `BeaconChain` named export `{ breakdown: unknown }`.

- [ ] **Step 1: `BeaconChain.tsx` for admin**

```tsx
'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Cloud, Radio, Smartphone, Upload } from 'lucide-react';
import { chainFromBreakdown, type ChainStep } from '../../beacon/beaconSim';
import { Panel } from '../ui/Panel';

const ICONS: Record<ChainStep['kind'], typeof Smartphone> = { sender: Smartphone, relay: Radio, uploader: Upload, server: Cloud };
const TONES: Record<ChainStep['kind'], string> = {
  sender: 'bg-anchor text-anchor-ink',
  relay: 'bg-accent text-on-accent',
  uploader: 'bg-accent text-on-accent',
  server: 'bg-live text-white',
};

export function BeaconChain({ breakdown }: { breakdown: unknown }) {
  const reduce = useReducedMotion();
  const chain = chainFromBreakdown(breakdown);
  if (!chain) return null;
  return (
    <Panel title="Beacon Link hop path" titleId="beacon-chain-title">
      <p className="mb-3 text-sm text-ink-2">
        Relayed over Bluetooth, {chain.hopCount} relay hop{chain.hopCount === 1 ? '' : 's'}. Relay ids are anonymous and rotate daily.
      </p>
      <ol className="flex items-start overflow-x-auto pb-2">
        {chain.steps.map((step, i) => {
          const Icon = ICONS[step.kind];
          return (
            <motion.li
              key={step.key}
              initial={reduce ? false : { opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: reduce ? 0 : i * 0.15, duration: 0.3 }}
              className="flex shrink-0 items-start"
            >
              {i > 0 && (
                <div className="mt-4 flex w-20 flex-col items-center gap-1">
                  <span className="h-0 w-full border-t-2 border-dotted border-route" />
                  <span className="font-mono text-xs text-ink-3">{step.secondsFromPrevious !== null ? `+${step.secondsFromPrevious} s` : ''}</span>
                </div>
              )}
              <div className="flex w-24 flex-col items-center gap-1.5 text-center">
                <span className={`grid size-9 place-items-center rounded-full ${TONES[step.kind]}`}>
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <span className="text-sm font-medium text-ink">{step.label}</span>
                {step.relayId && <span className="font-mono text-xs text-ink-3">{step.relayId}</span>}
              </div>
            </motion.li>
          );
        })}
      </ol>
    </Panel>
  );
}
```

- [ ] **Step 2: Wire it into the admin alert page**

In `frontend/web-admin/src/app/(dashboard)/alerts/[id]/page.tsx`: add `import { BeaconChain } from '../../../../components/domain/BeaconChain';` and insert `<BeaconChain breakdown={alert.confidence_breakdown} />` directly before `<Panel title="Sensor & confidence breakdown" titleId="signals-title">`.

- [ ] **Step 3: Build**

Run in `frontend/web-admin`: `npx tsc --noEmit` then `npm run build`
Expected: both succeed. If `text-on-accent` or `bg-live` is not a generated utility in admin's CSS, use the nearest admin token class that exists (check `src/app/globals.css`) and ledger it.

---

### Task 7: End-to-end verification and docs

**Files:**
- Modify: `PROGRESS.md`, `TODO.md`, `CONTRACTS.md` (§8 frontends row mention), `docs/contract-edges.txt` (already done in Task 2)
- Regenerate: `docs/dependency-graph.md`

- [ ] **Step 1: Start services**

From the repo root, in separate background shells:
`.venv/Scripts/python -m uvicorn user_backend.main:app --port 8000`
`.venv/Scripts/python -m uvicorn admin_backend.main:app --port 8001`
In `frontend/web-user`: `npm run dev`; in `frontend/web-admin`: `npm run dev`.
Expected: `GET http://127.0.0.1:8000/api/beacon/public-key` returns 200 (the key is in `.env` from Plan 1).

- [ ] **Step 2: Load the Playwright tools**

Use ToolSearch `select:mcp__plugin_playwright_playwright__browser_navigate,mcp__plugin_playwright_playwright__browser_snapshot,mcp__plugin_playwright_playwright__browser_click,mcp__plugin_playwright_playwright__browser_type,mcp__plugin_playwright_playwright__browser_take_screenshot,mcp__plugin_playwright_playwright__browser_resize,mcp__plugin_playwright_playwright__browser_emulate_media,mcp__plugin_playwright_playwright__browser_wait_for,mcp__plugin_playwright_playwright__browser_evaluate`.

- [ ] **Step 3: Happy path (Review Focus 2)**

Sign in at `http://localhost:5173/login` as `demo@silentsignal.dev` / `demo-password-123`. Open `/beacon`, click "Start Beacon Link", wait until the timeline shows the Delivery step done (up to 15 s).
Expected: header chips moved "No network, Beacon Link active" → "Reached internet" → "Delivered"; label "Simulated relay, real delivery"; delivery detail is either "Test SMS sent to N verified contacts" or "No verified contacts yet, so nobody was texted" (the seeded Priya is unverified, so expect the latter unless a contact was verified). Take a desktop screenshot `beacon-desktop.png`. Toggle "What a relay sees" and confirm hex bytes appear.

- [ ] **Step 4: Cancel path (Review Focus 3)**

Note the count of alerts from `/alerts`. Back on `/beacon`, click "Run again" and within 2 s click "I'm safe".
Expected: chip "Cancelled", timeline shows only the Broadcasting step plus "Cancelled before it reached anyone. The server recorded your cancel, so this SOS can never fire." The `/alerts` count is unchanged.

- [ ] **Step 5: Backend down (Review Focus 1)**

Stop the user backend. Reload `/beacon` (session stays in localStorage), click "Start Beacon Link".
Expected: the run completes; label "Simulated relay"; last step "Simulation only. Can't reach the SilentSignal server ...". Restart the backend afterwards.

- [ ] **Step 6: Phone width (Review Focus 4)**

Resize to 390 × 844, reload `/beacon`.
Expected: no horizontal page scroll (`document.documentElement.scrollWidth <= window.innerWidth` via browser_evaluate), scene visible, controls wrap, bottom nav shows 5 items. Screenshot `beacon-mobile.png`.

- [ ] **Step 7: Reduced motion (Review Focus 5)**

Emulate `prefers-reduced-motion: reduce`, run the demo.
Expected: no pulse rings or travelling dot (snapshot shows no animated circles around the sender), steps still complete.

- [ ] **Step 8: Replay and alert chains**

Open the "Real deliveries" tab: the Step 3 test alert is listed and replays. Open that alert's detail page at `/alerts/<id>`: the "How this alert reached us" chain renders. In the admin app (`http://localhost:5174`, `admin@silentsignal.dev` / `admin-password-123`), turn on the test-alert toggle on the dashboard, open the same alert: the "Beacon Link hop path" panel renders. Screenshot `admin-chain.png`.

- [ ] **Step 9: Docs and final checks**

Append a `## Beacon Link: Phase 3 web visualization (2026-09-28)` section to PROGRESS.md (what was built, the honesty rules, verification results from Steps 3 to 8, known limits: positions in replay are illustrative, relay coordinates are simulated in the demo). Tick `BL.3` in TODO.md. In CONTRACTS.md §8, add to the User web row: "`/beacon` (Beacon Link demo + replay) uses §2.4". Run `.venv/Scripts/python scripts/dep_graph.py` (expect no warnings), mobile `npm test` + `npm run typecheck`, web-user and web-admin `npm run build`.
Expected: all pass. Stop the dev servers and backends started in Step 1.
