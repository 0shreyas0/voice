// YIN fundamental-frequency estimator (de Cheveigné & Kawahara 2002). Pure: no DOM, no I/O, so it runs
// in the web mic source and in Node tests. Taking the first dip of the cumulative mean normalized
// difference below an absolute threshold is what keeps it on the fundamental when a harmonic is louder
// (plain autocorrelation jumps an octave there).

export interface YinOptions {
  /** Absolute threshold on the normalized difference: the first lag below it (then its local minimum) wins. */
  threshold?: number;
  /** A frame whose chosen lag scores at or above this is unvoiced. */
  unvoicedThreshold?: number;
  minHz?: number;
  maxHz?: number;
}

/** Pitch of one frame in Hz, or 0 when unvoiced (noise, silence). */
export function yinPitch(samples: Float32Array | number[], sampleRate: number, opts: YinOptions = {}): number {
  // Checked on 9 real voices (LibriSpeech, CMU Arctic, OSR) at the web mic framing vs pYIN: voiced recall
  // 0.67, precision 0.99, gross errors 0.49% (0.72% with threshold 0.15). A higher unvoicedThreshold
  // raised recall (0.80 at 0.4) but passed noisy frames (SNR ~3 dB) with ~40% wrong pitch.
  const threshold = opts.threshold ?? 0.2;
  const unvoicedThreshold = opts.unvoicedThreshold ?? 0.2;
  const tauMin = Math.max(2, Math.floor(sampleRate / (opts.maxHz ?? 500)));
  const tauMax = Math.ceil(sampleRate / (opts.minHz ?? 60));
  const window = samples.length - tauMax; // every lag compares the same `window` samples
  if (window <= 0 || tauMin >= tauMax) return 0;

  // Difference function d(tau) and its cumulative mean normalized form d'(tau) = d(tau) * tau / sum(d(1..tau)).
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let d = 0;
    for (let j = 0; j < window; j++) {
      const diff = samples[j] - samples[j + tau];
      d += diff * diff;
    }
    running += d;
    cmnd[tau] = running > 0 ? (d * tau) / running : 1;
  }

  // First lag under the threshold, followed down to the bottom of its dip; otherwise the global minimum.
  let best = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau < tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) {
    best = tauMin;
    for (let tau = tauMin + 1; tau <= tauMax; tau++) if (cmnd[tau] < cmnd[best]) best = tau;
  }
  if (cmnd[best] >= unvoicedThreshold) return 0;

  // Parabolic interpolation through the minimum and its neighbours for a sub-sample period.
  let shift = 0;
  if (best > 1 && best < tauMax) {
    const a = cmnd[best - 1];
    const b = cmnd[best];
    const c = cmnd[best + 1];
    const denom = a - 2 * b + c;
    if (b <= a && b <= c && denom > 0) shift = (a - c) / (2 * denom);
  }
  return sampleRate / (best + shift);
}
