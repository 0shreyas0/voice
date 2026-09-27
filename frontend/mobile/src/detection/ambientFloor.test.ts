// Ambient floor tracker: only steady, speech-free windows move the floor. Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAmbientTracker } from './ambientFloor';

const steady = (n: number, db: number) => Array<number>(n).fill(db);
// 95 frames at -50 with 5 dips to -60: std ~2.2 dB, 10th percentile -50 (the dips don't drag it down).
const quietWindow = () => Array.from({ length: 100 }, (_, i) => (i % 20 === 0 ? -60 : -50));

describe('ambient floor tracker', () => {
  it('is null until the first full 10 s window, then the 10th percentile', () => {
    const t = createAmbientTracker({ frameMs: 100, voicedDb: -35 });
    const w = quietWindow();
    for (let i = 0; i < 80; i += 20) t.push(w.slice(i, i + 20));
    assert.equal(t.floorDb(), null, '8 s is not a full window');
    t.push(w.slice(80));
    assert.equal(t.floorDb(), -50);
  });

  it('keeps the previous floor across a window with speech', () => {
    const t = createAmbientTracker({ frameMs: 100, voicedDb: -35 });
    t.push(steady(100, -50));
    const speech = steady(100, -50);
    speech[42] = -20;
    t.push(speech);
    assert.equal(t.floorDb(), -50);
  });

  it('keeps the previous floor across a loud, uneven window (scream / horn below the speech level)', () => {
    const t = createAmbientTracker({ frameMs: 100, voicedDb: -35 });
    t.push(steady(100, -50));
    t.push(Array.from({ length: 100 }, (_, i) => (i % 2 ? -40 : -60)));
    assert.equal(t.floorDb(), -50);
  });

  it('follows a steady change of environment, window by window regardless of push size', () => {
    const t = createAmbientTracker({ frameMs: 100, voicedDb: -35 });
    t.push(steady(150, -50).concat(steady(50, -44)));
    assert.equal(t.floorDb(), -50, 'second window is half -50, half -44: too uneven');
    t.push(steady(100, -44));
    assert.equal(t.floorDb(), -44);
  });

  it('uses the calibrated speech level and window options', () => {
    const t = createAmbientTracker({ frameMs: 50, voicedDb: -45, windowSeconds: 2 });
    t.push(steady(40, -40));
    assert.equal(t.floorDb(), null, '-40 dBFS is speech for this user');
    t.push(steady(40, -52));
    assert.equal(t.floorDb(), -52);
  });
});
