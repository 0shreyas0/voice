/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BLE_RANGE, MAX_HELPERS, MIN_HELPERS, chainFromBreakdown, choosePath, headerHopCount, hexPreview,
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
