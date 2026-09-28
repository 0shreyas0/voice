import type { BeaconNative } from './beaconLink';

type Subscription = { remove(): void };
export type NativeModuleShape = BeaconNative & {
  isSupported(): boolean;
  forget(hashHex: string): void;
  addListener(event: 'onEnvelope' | 'onNearby' | 'onServed' | 'onState', listener: (payload: Record<string, unknown>) => void): Subscription;
};

export const beaconNative: NativeModuleShape | null = null;
