import type { RelayHopOut } from './beaconSim';
import { encodeEnvelope, type TrailHop } from './envelope';
import { MAX_AGE_SECONDS, decodePacket, withHopCount, type PacketHeader } from './packet';

export const RELAY_LIMIT_PER_MINUTE = 6;
export const MAX_ENVELOPE_BYTES = 512;
export const MAX_FUTURE_SKEW_SECONDS = 300;

export type RelayReason = 'ok' | 'seen' | 'hop_limit' | 'expired' | 'rate_limited';
export type SeenMap = Record<string, number>;

export interface PendingUpload {
  msgIdHex: string;
  packetB64: string;
  relayPath: RelayHopOut[];
  attempts: number;
  nextAt: number;
}

export function decideRelay(header: PacketHeader, nowSec: number, seenBefore: boolean, relaysLastMinute: number): { relay: boolean; reason: RelayReason } {
  if (seenBefore) return { relay: false, reason: 'seen' };
  if (header.hopCount >= header.ttl) return { relay: false, reason: 'hop_limit' };
  const age = nowSec - header.createdAt;
  if (age > MAX_AGE_SECONDS || age < -MAX_FUTURE_SKEW_SECONDS) return { relay: false, reason: 'expired' };
  if (relaysLastMinute >= RELAY_LIMIT_PER_MINUTE) return { relay: false, reason: 'rate_limited' };
  return { relay: true, reason: 'ok' };
}

const round2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export function prepareRelay(packet: Uint8Array, trail: TrailHop[], me: TrailHop): Uint8Array {
  const { header } = decodePacket(packet);
  const hop: TrailHop = { relayId: me.relayId, seenAt: me.seenAt, lat: round2(me.lat), lng: round2(me.lng) };
  const bumped = withHopCount(packet, header.hopCount + 1);
  const withMe = encodeEnvelope(bumped, [...trail, hop]);
  return withMe.length <= MAX_ENVELOPE_BYTES ? withMe : encodeEnvelope(bumped, trail);
}

export function uploadPath(trail: TrailHop[], me: TrailHop): RelayHopOut[] {
  return [...trail, me].map((h) => ({
    relay: h.relayId,
    seen_at: new Date(h.seenAt * 1000).toISOString(),
    lat: round2(h.lat),
    lng: round2(h.lng),
  }));
}

export function pruneSeen(seen: SeenMap, nowSec: number): SeenMap {
  return Object.fromEntries(Object.entries(seen).filter(([, at]) => nowSec - at <= MAX_AGE_SECONDS));
}

export function countRecent(times: number[], nowSec: number, windowSec = 60): number {
  return times.filter((t) => nowSec - t < windowSec).length;
}

export function backoffSeconds(attempts: number): number {
  return Math.min(60, 2 ** (attempts + 1));
}

export function dueUploads(queue: PendingUpload[], nowSec: number): PendingUpload[] {
  return queue.filter((item) => item.nextAt <= nowSec);
}

export function afterFailure(item: PendingUpload, nowSec: number): PendingUpload {
  return { ...item, attempts: item.attempts + 1, nextAt: nowSec + backoffSeconds(item.attempts) };
}
