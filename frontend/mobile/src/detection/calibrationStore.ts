// Calm-voice calibration recorded on the setup screen and sent with session/start, where the server
// turns it into the user's baseline. This is the web version (localStorage); iOS/Android use
// calibrationStore.native.ts, which keeps the same API and stores it in a file.

export interface Calibration {
  amplitudeDb: number[];
  /** Pitch per frame, aligned with amplitudeDb; only when the mic source provides it. */
  f0Hz?: number[];
  recordedAt: string;
}

const KEY = 'silentsignal.calibration';
let memory: Calibration | null = null;

const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');

export function saveCalibration(c: Calibration): void {
  memory = c;
  try {
    storage()?.setItem(KEY, JSON.stringify(c));
  } catch {
    // storage full / disabled: the in-memory copy still covers this app session
  }
}

export function loadCalibration(): Calibration | null {
  try {
    const raw = storage()?.getItem(KEY);
    if (raw) {
      const c = JSON.parse(raw);
      if (isNumbers(c?.amplitudeDb) && typeof c.recordedAt === 'string' && (c.f0Hz === undefined || isNumbers(c.f0Hz))) {
        return c as Calibration;
      }
    }
  } catch {
    // unreadable storage: fall back to memory
  }
  return memory;
}

export function clearCalibration(): void {
  memory = null;
  try {
    storage()?.removeItem(KEY);
  } catch {
    // nothing stored
  }
}
