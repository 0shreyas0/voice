import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KeyValueStore } from './beaconLink';

export const appStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
};

export const secureStore: KeyValueStore = appStore;
