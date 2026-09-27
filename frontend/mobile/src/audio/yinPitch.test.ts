// YIN pitch: accurate on clean and harmonic-heavy voiced frames (the octave-error trap), 0 on noise and silence.
// Frames are the web mic source's analyser buffer: 2048 samples at 48 kHz.
// Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { yinPitch } from './yinPitch';

const RATE = 48000;
const N = 2048;

/** Deterministic PRNG (mulberry32) so the noisy cases are reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One frame of a harmonic tone: amps[k] is the amplitude of harmonic k+1, each with a random phase, plus uniform noise. */
function tone(f0: number, amps: number[], rand: () => number, noise = 0, rate = RATE): Float32Array {
  const phases = amps.map(() => rand() * 2 * Math.PI);
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let x = 0;
    for (let k = 0; k < amps.length; k++) x += amps[k] * Math.sin((2 * Math.PI * f0 * (k + 1) * i) / rate + phases[k]);
    out[i] = x + noise * (rand() * 2 - 1);
  }
  return out;
}

const relErr = (hz: number, expected: number) => Math.abs(hz - expected) / expected;

describe('yinPitch', () => {
  it('pure 220 Hz sine', () => {
    for (const rate of [48000, 44100]) {
      const hz = yinPitch(tone(220, [0.5], rng(1), 0, rate), rate);
      assert.ok(relErr(hz, 220) < 0.005, `${rate} Hz sample rate: got ${hz}`);
    }
  });

  it('120 Hz vowel with 2nd/3rd harmonics louder than the fundamental: every frame within 2%, no octave errors', () => {
    const rand = rng(42);
    let octaveErrors = 0;
    for (let frame = 0; frame < 200; frame++) {
      const f0 = 120 * (1 + 0.03 * (rand() * 2 - 1)); // a little jitter between frames
      const hz = yinPitch(tone(f0, [0.2, 1.0, 0.7, 0.3], rand, 0.03), RATE);
      if (relErr(hz, 2 * f0) < 0.1 || relErr(hz, f0 / 2) < 0.1) octaveErrors++;
      assert.ok(relErr(hz, f0) <= 0.02, `frame ${frame}: expected ${f0.toFixed(1)} Hz, got ${hz}`);
    }
    assert.equal(octaveErrors, 0);
  });

  it('85 Hz low voice', () => {
    const rand = rng(7);
    for (let frame = 0; frame < 50; frame++) {
      const hz = yinPitch(tone(85, [1.0, 0.6, 0.4], rand, 0.02), RATE);
      assert.ok(relErr(hz, 85) <= 0.02, `frame ${frame}: got ${hz}`);
    }
  });

  it('noisy voiced frames: right pitch up to street-level noise, mostly rejected beyond it', () => {
    for (const noise of [0.3, 0.35, 0.4, 0.5]) {
      const rand = rng(11);
      let wrong = 0;
      for (let frame = 0; frame < 200; frame++) {
        const hz = yinPitch(tone(150, [0.5, 0.3, 0.2], rand, noise), RATE);
        if (hz !== 0 && relErr(hz, 150) > 0.05) wrong++;
      }
      // threshold 0.15 got 98/200 frames an octave low at noise 0.35
      if (noise <= 0.35) assert.equal(wrong, 0, `noise ${noise}`);
      else assert.ok(wrong <= 10, `noise ${noise}: ${wrong}/200 wrong`);
    }
  });

  it('white noise is unvoiced', () => {
    const rand = rng(3);
    for (let frame = 0; frame < 50; frame++) {
      const noise = Float32Array.from({ length: N }, () => rand() * 2 - 1);
      assert.equal(yinPitch(noise, RATE), 0, `frame ${frame}`);
    }
  });

  it('silence is unvoiced', () => {
    assert.equal(yinPitch(new Array<number>(N).fill(0), RATE), 0);
  });
});
