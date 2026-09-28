import { PermissionsAndroid, Platform, type Permission } from 'react-native';

export async function requestBeaconPermissions(): Promise<{ granted: boolean; missing: string[] }> {
  if (Platform.OS !== 'android') return { granted: false, missing: ['android'] };
  const version = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10);
  const wanted: Permission[] = version >= 31
    ? [
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADVERTISE,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  if (version >= 33) wanted.push(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  const result = await PermissionsAndroid.requestMultiple(wanted);
  const missing = wanted.filter((p) => result[p] !== PermissionsAndroid.RESULTS.GRANTED);
  return { granted: missing.length === 0, missing };
}
