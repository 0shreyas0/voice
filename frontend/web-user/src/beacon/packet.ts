export const BEACON_VERSION = 1;
export const HEADER_BYTES = 24;
export const MAX_PACKET_BYTES = 512;
export const DEFAULT_TTL = 6;
export const MAX_AGE_SECONDS = 1800;

export type PacketType = 'sos' | 'cancel';

export interface PacketHeader {
  version: number;
  type: PacketType;
  msgId: Uint8Array;
  createdAt: number;
  ttl: number;
  hopCount: number;
}

const TYPE_CODE: Record<PacketType, number> = { sos: 1, cancel: 2 };
const CODE_TYPE: Record<number, PacketType> = { 1: 'sos', 2: 'cancel' };

export class PacketError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PacketError';
  }
}

export function encodePacket(header: PacketHeader, ciphertext: Uint8Array): Uint8Array {
  if (header.msgId.length !== 16) throw new PacketError('msg_id must be 16 bytes');
  const total = HEADER_BYTES + ciphertext.length;
  if (total > MAX_PACKET_BYTES) throw new PacketError(`packet is ${total} bytes, max ${MAX_PACKET_BYTES}`);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out[0] = header.version;
  out[1] = TYPE_CODE[header.type];
  out.set(header.msgId, 2);
  view.setUint32(18, header.createdAt >>> 0, false);
  out[22] = header.ttl;
  out[23] = header.hopCount;
  out.set(ciphertext, HEADER_BYTES);
  return out;
}

export function decodePacket(bytes: Uint8Array): { header: PacketHeader; ciphertext: Uint8Array } {
  if (bytes.length <= HEADER_BYTES) throw new PacketError('truncated packet');
  if (bytes.length > MAX_PACKET_BYTES) throw new PacketError('packet too large');
  if (bytes[0] !== BEACON_VERSION) throw new PacketError(`unsupported version ${bytes[0]}`);
  const type = CODE_TYPE[bytes[1]];
  if (!type) throw new PacketError(`unknown packet type ${bytes[1]}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    header: {
      version: bytes[0],
      type,
      msgId: bytes.slice(2, 18),
      createdAt: view.getUint32(18, false),
      ttl: bytes[22],
      hopCount: bytes[23],
    },
    ciphertext: bytes.slice(HEADER_BYTES),
  };
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function withHopCount(packet: Uint8Array, hopCount: number): Uint8Array {
  if (!Number.isInteger(hopCount) || hopCount < 0 || hopCount > 255) throw new PacketError('hop_count must be 0..255');
  const out = packet.slice();
  out[23] = hopCount;
  return out;
}
