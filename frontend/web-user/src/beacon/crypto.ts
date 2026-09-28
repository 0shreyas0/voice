import { blake2b } from '@noble/hashes/blake2.js';
import nacl from 'tweetnacl';
import { BEACON_VERSION, DEFAULT_TTL, encodePacket, toHex, type PacketType } from './packet';

export const SIGNATURE_BYTES = 64;

export interface DeviceKey {
  deviceId: string;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export interface BeaconPayload {
  v: 1;
  t: PacketType;
  mid: string;
  ca: number;
  dev: string;
  uid: string;
  aid: string;
  r?: 'codeword' | 'manual';
  lat: number | null;
  lng: number | null;
  acc: number | null;
  fix: number | null;
  bat: number | null;
  test: boolean;
}

export interface BuildInput {
  type: PacketType;
  device: DeviceKey;
  userId: string;
  alertId: string;
  reason?: 'codeword' | 'manual';
  location?: { lat: number; lng: number; accuracy: number | null; fixAt: number } | null;
  battery?: number | null;
  test?: boolean;
  backendPublicKey: Uint8Array;
  now?: number;
  msgId?: Uint8Array;
  ttl?: number;
  ephemeral?: nacl.BoxKeyPair;
}

export function sealedBoxNonce(ephemeralPublic: Uint8Array, recipientPublic: Uint8Array): Uint8Array {
  const input = new Uint8Array(64);
  input.set(ephemeralPublic, 0);
  input.set(recipientPublic, 32);
  return blake2b(input, { dkLen: 24 });
}

export function sealTo(recipientPublic: Uint8Array, message: Uint8Array, ephemeral: nacl.BoxKeyPair = nacl.box.keyPair()): Uint8Array {
  const nonce = sealedBoxNonce(ephemeral.publicKey, recipientPublic);
  const boxed = nacl.box(message, nonce, recipientPublic, ephemeral.secretKey);
  const out = new Uint8Array(32 + boxed.length);
  out.set(ephemeral.publicKey, 0);
  out.set(boxed, 32);
  return out;
}

export function openSealed(recipient: nacl.BoxKeyPair, sealed: Uint8Array): Uint8Array | null {
  if (sealed.length < 32 + nacl.box.overheadLength) return null;
  const ephemeralPublic = sealed.slice(0, 32);
  const nonce = sealedBoxNonce(ephemeralPublic, recipient.publicKey);
  return nacl.box.open(sealed.slice(32), nonce, ephemeralPublic, recipient.secretKey);
}

export function deviceKeyFromSeed(deviceId: string, seed: Uint8Array): DeviceKey {
  const pair = nacl.sign.keyPair.fromSeed(seed);
  return { deviceId, publicKey: pair.publicKey, secretKey: pair.secretKey };
}

export function generateDeviceKey(deviceId: string): DeviceKey {
  const pair = nacl.sign.keyPair();
  return { deviceId, publicKey: pair.publicKey, secretKey: pair.secretKey };
}

export function splitPlaintext(plaintext: Uint8Array): { body: Uint8Array; signature: Uint8Array } {
  return {
    body: plaintext.slice(0, plaintext.length - SIGNATURE_BYTES),
    signature: plaintext.slice(plaintext.length - SIGNATURE_BYTES),
  };
}

export function buildPacket(input: BuildInput): { packet: Uint8Array; msgId: Uint8Array; payload: BeaconPayload } {
  const msgId = input.msgId ?? nacl.randomBytes(16);
  const createdAt = input.now ?? Math.floor(Date.now() / 1000);
  const payload: BeaconPayload = {
    v: 1,
    t: input.type,
    mid: toHex(msgId),
    ca: createdAt,
    dev: input.device.deviceId,
    uid: input.userId,
    aid: input.alertId,
    ...(input.type === 'sos' ? { r: input.reason ?? 'manual' } : {}),
    lat: input.location?.lat ?? null,
    lng: input.location?.lng ?? null,
    acc: input.location?.accuracy ?? null,
    fix: input.location?.fixAt ?? null,
    bat: input.battery ?? null,
    test: input.test ?? false,
  };
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const signature = nacl.sign.detached(body, input.device.secretKey);
  const plaintext = new Uint8Array(body.length + SIGNATURE_BYTES);
  plaintext.set(body, 0);
  plaintext.set(signature, body.length);
  const ciphertext = sealTo(input.backendPublicKey, plaintext, input.ephemeral);
  const packet = encodePacket(
    { version: BEACON_VERSION, type: input.type, msgId, createdAt, ttl: input.ttl ?? DEFAULT_TTL, hopCount: 0 },
    ciphertext,
  );
  return { packet, msgId, payload };
}
