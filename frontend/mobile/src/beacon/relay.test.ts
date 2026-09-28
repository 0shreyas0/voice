/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeEnvelope } from './envelope';
import { decodePacket, encodePacket, type PacketHeader } from './packet';
import {
  MAX_ENVELOPE_BYTES, RELAY_LIMIT_PER_MINUTE, afterFailure, backoffSeconds, countRecent, decideRelay, dueUploads, prepareRelay, pruneSeen, uploadPath,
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

  it('keeps a relayed envelope within one GATT value by skipping the trail entry when full', () => {
    const big = encodePacket(header(), new Uint8Array(410).fill(1));
    const longTrail = Array.from({ length: 6 }, (_, i) => ({ relayId: `0000000${i}`, seenAt: NOW - 10, lat: null, lng: null }));
    const bytes = prepareRelay(big, longTrail, { relayId: 'deadbeef', seenAt: NOW, lat: null, lng: null });
    assert.ok(bytes.length <= MAX_ENVELOPE_BYTES, `${bytes.length}`);
    const out = decodeEnvelope(bytes);
    assert.equal(decodePacket(out.packet).header.hopCount, 2);
    assert.equal(out.trail.length, 6);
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
