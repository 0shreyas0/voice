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
