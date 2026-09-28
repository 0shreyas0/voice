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
