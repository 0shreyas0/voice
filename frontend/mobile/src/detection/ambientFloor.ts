// On-device ambient noise floor (dBFS), sent to the server as `ambient_floor_db` so its thresholds can
// follow the environment (a train platform is louder than a bedroom). Pure: no I/O, no timers.
//
// Frames are collected into consecutive windows; a full window updates the floor to its 10th-percentile
// level only when it is steady background: no speech (every frame below voicedDb) and a small spread,
// so a scream or a horn can never raise the floor. Otherwise the previous floor is kept.

export interface AmbientTracker {
  push(frames: number[]): void;
  /** null until the first accepted window. */
  floorDb(): number | null;
}

export function createAmbientTracker({
  frameMs,
  voicedDb,
  windowSeconds = 10,
  maxStdDb = 2.5,
}: {
  frameMs: number;
  voicedDb: number;
  windowSeconds?: number;
  maxStdDb?: number;
}): AmbientTracker {
  const size = Math.max(1, Math.round((windowSeconds * 1000) / frameMs));
  let pending: number[] = [];
  let floor: number | null = null;

  function consider(window: number[]) {
    if (window.some((db) => db >= voicedDb)) return;
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const std = Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length);
    if (std >= maxStdDb) return;
    const sorted = window.slice().sort((a, b) => a - b);
    floor = sorted[Math.floor((sorted.length - 1) * 0.1)];
  }

  return {
    push(frames) {
      pending = pending.concat(frames);
      while (pending.length >= size) {
        consider(pending.slice(0, size));
        pending = pending.slice(size);
      }
    },
    floorDb: () => floor,
  };
}
