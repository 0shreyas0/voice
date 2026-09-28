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
