import nacl from 'tweetnacl';
import { api, type BeaconRelayResponse } from '@/api';
import { buildPacket, generateDeviceKey, type DeviceKey } from './crypto';
import { fromBase64, toBase64, toHex, withHopCount } from './packet';
import type { RelayHopOut } from './beaconSim';

export interface DemoPacket {
  device: DeviceKey;
  backendKey: Uint8Array;
  userId: string;
  alertId: string;
  packet: Uint8Array;
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

export async function prepareDemoPacket(userId: string, location: { lat: number; lng: number } | null): Promise<DemoPacket> {
  const { public_key } = await api.beaconPublicKey();
  const backendKey = fromBase64(public_key);
  const device = generateDeviceKey(`web-demo-${toHex(nacl.randomBytes(6))}`);
  await api.registerBeaconDevice(device.deviceId, toBase64(device.publicKey));
  const now = Math.floor(Date.now() / 1000);
  const alertId = crypto.randomUUID();
  const { packet } = buildPacket({
    type: 'sos',
    device,
    userId,
    alertId,
    reason: 'manual',
    location: location ? { lat: round6(location.lat), lng: round6(location.lng), accuracy: null, fixAt: now } : null,
    test: true,
    backendPublicKey: backendKey,
    now,
  });
  return { device, backendKey, userId, alertId, packet };
}

export function cancelPacketFor(demo: DemoPacket): Uint8Array {
  return buildPacket({
    type: 'cancel',
    device: demo.device,
    userId: demo.userId,
    alertId: demo.alertId,
    test: true,
    backendPublicKey: demo.backendKey,
  }).packet;
}

export function uploadThroughRelays(packet: Uint8Array, hopCount: number, relayPath: RelayHopOut[]): Promise<BeaconRelayResponse> {
  return api.relayBeacon(toBase64(withHopCount(packet, hopCount)), relayPath);
}

export async function countTexts(alertId: string, attempts = 5): Promise<number> {
  for (let i = 0; i < attempts; i++) {
    const detail = await api.getAlert(alertId);
    if (detail.dispatches.length > 0 || i === attempts - 1) return detail.dispatches.length;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return 0;
}
