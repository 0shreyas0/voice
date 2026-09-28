import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { KeyValueStore } from './beaconLink';

export const appStore: KeyValueStore = {
  get: (key) => AsyncStorage.getItem(key),
  set: (key, value) => AsyncStorage.setItem(key, value),
};

export const secureStore: KeyValueStore = {
  get: (key) => SecureStore.getItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_')),
  set: (key, value) => SecureStore.setItemAsync(key.replace(/[^A-Za-z0-9._-]/g, '_'), value),
};
