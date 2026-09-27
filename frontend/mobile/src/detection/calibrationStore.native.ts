// Native (iOS/Android) version of calibrationStore.ts, same API: the calibration is a JSON file in the app's
// document directory, written and read with expo-file-system's synchronous File API (in Expo Go), so it
// survives app restarts and callers stay synchronous.
import { File, Paths } from 'expo-file-system';
import type { Calibration } from './calibrationStore';

let memory: Calibration | null = null;

const file = () => new File(Paths.document, 'silentsignal.calibration.json');
const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');

export function saveCalibration(c: Calibration): void {
  memory = c;
  try {
    file().write(JSON.stringify(c));
  } catch {
    // disk full / unwritable: the in-memory copy still covers this app session
  }
}

export function loadCalibration(): Calibration | null {
  try {
    const f = file();
    if (f.exists) {
      const c = JSON.parse(f.textSync());
      if (isNumbers(c?.amplitudeDb) && typeof c.recordedAt === 'string' && (c.f0Hz === undefined || isNumbers(c.f0Hz))) {
        return c as Calibration;
      }
    }
  } catch {
    // unreadable file: fall back to memory
  }
  return memory;
}

export function clearCalibration(): void {
  memory = null;
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // nothing stored
  }
}
