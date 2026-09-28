import * as Crypto from 'expo-crypto';
import nacl from 'tweetnacl';

export function installBeaconPrng(): void {
  nacl.setPRNG((target, length) => {
    for (let offset = 0; offset < length; offset += 1024) {
      target.set(Crypto.getRandomBytes(Math.min(1024, length - offset)), offset);
    }
  });
}
