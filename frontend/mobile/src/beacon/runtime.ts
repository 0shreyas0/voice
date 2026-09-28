import { useEffect, useState } from 'react';
import type { ApiClient } from '../api/client';
import { createBeaconLink, type BeaconEvent, type BeaconLink } from './beaconLink';
import { appStore, secureStore } from './keyStore';
import { beaconNative } from './nativeBeacon';

let instance: BeaconLink | null = null;
let lastLocation: { lat: number; lng: number } | null = null;
let broadcasting = false;
const listeners = new Set<(event: BeaconEvent) => void>();

export function setBeaconLocation(location: { lat: number; lng: number } | null) {
  if (location) lastLocation = location;
}

export function getBeaconLink(api: ApiClient, userId: () => string | null): BeaconLink | null {
  if (!beaconNative) return null;
  if (instance) return instance;
  const native = beaconNative;
  instance = createBeaconLink({
    native,
    api,
    store: appStore,
    secureStore,
    nowMs: () => Date.now(),
    location: () => lastLocation,
    userId,
    onEvent: (event) => {
      if (event.type === 'sos_broadcasting') broadcasting = true;
      if (event.type === 'sos_stopped') broadcasting = false;
      listeners.forEach((listener) => listener(event));
    },
  });
  const link = instance;
  native.addListener('onEnvelope', (payload) => {
    if (typeof payload.envelopeBase64 === 'string') link.handleEnvelope(payload.envelopeBase64).catch(() => {});
  });
  setInterval(() => link.flushUploads().catch(() => {}), 10_000);
  link.relayModeOn().then((on) => (on ? link.setRelayMode(true) : undefined)).catch(() => {});
  return instance;
}

export function useBeaconStatus() {
  const [state, setState] = useState<{ broadcasting: boolean; lastEvent: string | null }>({ broadcasting, lastEvent: null });
  useEffect(() => {
    const listener = (event: BeaconEvent) => setState({ broadcasting, lastEvent: event.type });
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
}
