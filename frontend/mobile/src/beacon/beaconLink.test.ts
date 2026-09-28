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
