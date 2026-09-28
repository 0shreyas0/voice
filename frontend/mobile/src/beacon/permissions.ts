export async function requestBeaconPermissions(): Promise<{ granted: boolean; missing: string[] }> {
  return { granted: false, missing: ['android'] };
}
