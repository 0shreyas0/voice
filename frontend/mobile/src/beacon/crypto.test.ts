/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import nacl from 'tweetnacl';
import { buildPacket, deviceKeyFromSeed, openSealed, sealTo, sealedBoxNonce, splitPlaintext } from './crypto';
import { MAX_PACKET_BYTES, decodePacket, toHex } from './packet';

const seed = (byte: number) => new Uint8Array(32).fill(byte);
const backend = nacl.box.keyPair.fromSecretKey(seed(1));
const device = deviceKeyFromSeed('device-under-test', seed(2));

describe('beacon crypto', () => {
  it('builds a packet the backend can open and verify', () => {
    const { packet, msgId, payload } = buildPacket({
      type: 'sos', device, userId: 'user-1', alertId: 'alert-1', reason: 'codeword',
      location: { lat: 19.0176, lng: 72.8562, accuracy: 12, fixAt: 1790000000 }, battery: 41,
      backendPublicKey: backend.publicKey, now: 1790000005,
    });
    const { header, ciphertext } = decodePacket(packet);
    assert.equal(header.type, 'sos');
    assert.equal(header.createdAt, 1790000005);
    assert.equal(header.hopCount, 0);
    assert.equal(toHex(header.msgId), toHex(msgId));
    const plaintext = openSealed(backend, ciphertext);
    assert.ok(plaintext);
    const { body, signature } = splitPlaintext(plaintext);
    assert.ok(nacl.sign.detached.verify(body, signature, device.publicKey));
    const parsed = JSON.parse(new TextDecoder().decode(body));
    assert.deepEqual(parsed, payload);
    assert.equal(parsed.mid, toHex(msgId));
    assert.equal(parsed.ca, 1790000005);
    assert.equal(parsed.r, 'codeword');
  });

  it('omits the reason on cancel packets', () => {
    const { payload } = buildPacket({ type: 'cancel', device, userId: 'u', alertId: 'a', backendPublicKey: backend.publicKey });
    assert.equal('r' in payload, false);
  });

  it('uses a 24-byte deterministic sealed-box nonce', () => {
    const a = sealedBoxNonce(seed(3), seed(4));
    assert.equal(a.length, 24);
    assert.deepEqual(a, sealedBoxNonce(seed(3), seed(4)));
    assert.notDeepEqual(a, sealedBoxNonce(seed(4), seed(3)));
  });

  it('refuses tampered ciphertext and the wrong recipient', () => {
    const sealed = sealTo(backend.publicKey, new Uint8Array([1, 2, 3]));
    const tampered = sealed.slice();
    tampered[tampered.length - 1] ^= 1;
    assert.equal(openSealed(backend, tampered), null);
    assert.equal(openSealed(nacl.box.keyPair(), sealed), null);
  });

  it('stays under the size cap with worst-case field lengths', () => {
    const long = '00000000-0000-4000-8000-000000000000';
    const { packet } = buildPacket({
      type: 'sos', device: deviceKeyFromSeed(long, seed(5)), userId: long, alertId: long, reason: 'codeword',
      location: { lat: -89.123456789, lng: -179.123456789, accuracy: 99999.123456, fixAt: 4294967295 },
      battery: 100, test: true, backendPublicKey: backend.publicKey, now: 4294967295,
    });
    assert.ok(packet.length <= MAX_PACKET_BYTES, `packet is ${packet.length} bytes`);
  });
});
