import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { BeaconNative } from './beaconLink';

type Subscription = { remove(): void };
export type NativeModuleShape = BeaconNative & {
  isSupported(): boolean;
  forget(hashHex: string): void;
  addListener(event: 'onEnvelope' | 'onNearby' | 'onServed' | 'onState', listener: (payload: Record<string, unknown>) => void): Subscription;
};

const loaded = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModuleShape>('BeaconLink') : null;

export const beaconNative: NativeModuleShape | null = loaded && loaded.isSupported() ? loaded : null;
