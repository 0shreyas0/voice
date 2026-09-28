import { blake2b } from '@noble/hashes/blake2.js';
import { PacketError, toHex } from './packet';

export const TRAIL_ENTRY_BYTES = 12;
export const UNKNOWN_COORD = 0x7fff;
export const PRESENCE_HASH = '00000000';

export interface TrailHop {
  relayId: string;
  seenAt: number;
  lat: number | null;
  lng: number | null;
}

export function fromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new PacketError('invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function toCoord(value: number | null): number {
  if (value === null || !Number.isFinite(value)) return UNKNOWN_COORD;
  return Math.max(-32767, Math.min(32766, Math.round(value * 100)));
}

function fromCoord(raw: number): number | null {
  return raw === UNKNOWN_COORD ? null : raw / 100;
}

export function encodeEnvelope(packet: Uint8Array, trail: TrailHop[]): Uint8Array {
  if (packet.length > 0xffff) throw new PacketError('packet too large');
  if (trail.length > 255) throw new PacketError('trail too long');
  const out = new Uint8Array(2 + packet.length + 1 + trail.length * TRAIL_ENTRY_BYTES);
  const view = new DataView(out.buffer);
  view.setUint16(0, packet.length, false);
  out.set(packet, 2);
  let at = 2 + packet.length;
  out[at] = trail.length;
  at += 1;
  for (const hop of trail) {
    const relay = fromHex(hop.relayId);
    if (relay.length !== 4) throw new PacketError('relay id must be 4 bytes');
    out.set(relay, at);
    view.setUint32(at + 4, hop.seenAt >>> 0, false);
    view.setInt16(at + 8, toCoord(hop.lat), false);
    view.setInt16(at + 10, toCoord(hop.lng), false);
    at += TRAIL_ENTRY_BYTES;
  }
  return out;
}

export function decodeEnvelope(bytes: Uint8Array): { packet: Uint8Array; trail: TrailHop[] } {
  if (bytes.length < 3) throw new PacketError('truncated envelope');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const packetLength = view.getUint16(0, false);
  if (bytes.length < 2 + packetLength + 1) throw new PacketError('truncated envelope');
  const packet = bytes.slice(2, 2 + packetLength);
  const count = bytes[2 + packetLength];
  const start = 3 + packetLength;
  if (bytes.length !== start + count * TRAIL_ENTRY_BYTES) throw new PacketError('trail length does not match');
  const trail: TrailHop[] = [];
  for (let i = 0; i < count; i++) {
    const at = start + i * TRAIL_ENTRY_BYTES;
    trail.push({
      relayId: toHex(bytes.slice(at, at + 4)),
      seenAt: view.getUint32(at + 4, false),
      lat: fromCoord(view.getInt16(at + 8, false)),
      lng: fromCoord(view.getInt16(at + 10, false)),
    });
  }
  return { packet, trail };
}

export function msgHash(msgId: Uint8Array): string {
  const hash = toHex(blake2b(msgId, { dkLen: 4 }));
  return hash === PRESENCE_HASH ? '00000001' : hash;
}
