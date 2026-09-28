/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_TTL, HEADER_BYTES, MAX_PACKET_BYTES, PacketError, decodePacket, encodePacket, fromBase64, toBase64, toHex, withHopCount,
  type PacketHeader,
} from './packet';

const header: PacketHeader = {
  version: 1, type: 'sos', msgId: new Uint8Array(16).fill(7), createdAt: 1790000000, ttl: DEFAULT_TTL, hopCount: 2,
};

describe('beacon packet', () => {
  it('round-trips the header and ciphertext', () => {
    const ciphertext = new Uint8Array([1, 2, 3, 4, 5]);
    const bytes = encodePacket(header, ciphertext);
    assert.equal(bytes.length, HEADER_BYTES + 5);
    const decoded = decodePacket(bytes);
    assert.deepEqual(decoded.header, header);
    assert.deepEqual(decoded.ciphertext, ciphertext);
  });

  it('lays out fields big-endian at fixed offsets', () => {
    const bytes = encodePacket({ ...header, type: 'cancel' }, new Uint8Array([9]));
    assert.equal(bytes[0], 1);
    assert.equal(bytes[1], 2);
    assert.equal(toHex(bytes.slice(18, 22)), '6ab13b80');
    assert.equal(bytes[22], 6);
    assert.equal(bytes[23], 2);
  });

  it('rejects packets over the size cap', () => {
    assert.throws(() => encodePacket(header, new Uint8Array(MAX_PACKET_BYTES)), PacketError);
  });

  it('rejects a bad msg_id length', () => {
    assert.throws(() => encodePacket({ ...header, msgId: new Uint8Array(8) }, new Uint8Array([1])), PacketError);
  });

  it('rejects truncated, unknown version and unknown type', () => {
    assert.throws(() => decodePacket(new Uint8Array(HEADER_BYTES)), PacketError);
    const bytes = encodePacket(header, new Uint8Array([1]));
    const badVersion = bytes.slice();
    badVersion[0] = 9;
    assert.throws(() => decodePacket(badVersion), PacketError);
    const badType = bytes.slice();
    badType[1] = 7;
    assert.throws(() => decodePacket(badType), PacketError);
  });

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

  it('base64 and hex helpers are exact', () => {
    const bytes = new Uint8Array([0, 1, 254, 255, 128]);
    assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
    assert.equal(toBase64(bytes), 'AAH+/4A=');
    assert.equal(toHex(bytes), '0001feff80');
  });
});
