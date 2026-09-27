// M26 done criteria: run the detection loop against the mock audio fixtures with a mocked API client
// and assert the backend is called correctly and trigger handling fires only for the trigger fixtures.
// Run: npm test
/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, type EvaluateRequest, type EvaluateResponse } from '../api/client';
import { createFixtureSource, DEFAULT_MOCK_PHRASES, type AudioFixture } from './fixtureSource';
import { FIXTURES } from './fixtures';
import {
  createDetectionLoop,
  type AudioChunk,
  type AudioSource,
  type DetectionLoop,
  type LocationProvider,
  type LoopEvent,
} from './loop';

const fixture = (name: string): AudioFixture => {
  const f = FIXTURES.find((x) => x.fixture.name === name);
  assert.ok(f, `fixture ${name} exists`);
  return f.fixture;
};

/**
 * Test double for POST /api/detection/evaluate. It follows the contract's evaluate steps
 * (cancel word while pending -> cancelled; one pending alert at a time) but uses a trivial
 * stand-in for the server's feature extraction + fusion: trigger on the code word, or on
 * >= 12 s of silence reported by the phone. The real engine runs in the live smoke test.
 */
function fakeBackend(phrases = DEFAULT_MOCK_PHRASES) {
  const calls: EvaluateRequest[] = [];
  let pending: string | null = null;
  let created = 0;
  const empty: EvaluateResponse = {
    trigger: false,
    confidence_breakdown: {},
    alert_event_id: null,
    cancel_window_seconds: null,
    dispatch_at: null,
    cancelled_alert_id: null,
    pending_alert_id: null,
  };
  const evaluate = async (req: EvaluateRequest): Promise<EvaluateResponse> => {
    calls.push(structuredClone(req));
    const text = (req.transcript ?? '').toLowerCase();
    if (pending && text.includes(phrases.cancelword)) {
      const id = pending;
      pending = null;
      return { ...empty, cancelled_alert_id: id };
    }
    const trigger = text.includes(phrases.codeword) || (req.silence_seconds ?? 0) >= 12;
    if (!trigger) return empty;
    if (pending) return { ...empty, trigger: true, pending_alert_id: pending };
    pending = `alert-${++created}`;
    return {
      ...empty,
      trigger: true,
      alert_event_id: pending,
      cancel_window_seconds: 30,
      dispatch_at: '2026-09-26T12:00:30+00:00',
    };
  };
  return { calls, evaluate };
}

async function run(name: string, opts: { location?: LocationProvider } = {}) {
  const backend = fakeBackend();
  const events: LoopEvent[] = [];
  const loop = createDetectionLoop({
    source: createFixtureSource(fixture(name)),
    evaluate: backend.evaluate,
    onEvent: (e) => events.push(e),
    location: opts.location,
    sleep: async () => {}, // replay instantly
  });
  await loop.start();
  const of = <T extends LoopEvent['type']>(type: T) => events.filter((e) => e.type === type) as Extract<LoopEvent, { type: T }>[];
  return { calls: backend.calls, events, of, loop };
}

function assertWellFormed(calls: EvaluateRequest[], fixtureFrames: number) {
  for (const [i, req] of calls.entries()) {
    assert.equal(req.frame_ms, 100, `call ${i} frame_ms`);
    assert.ok(Array.isArray(req.amplitude_db) && req.amplitude_db.length > 0, `call ${i} has an envelope`);
    assert.ok(req.amplitude_db.length <= 300, `call ${i} envelope capped at 30 s`);
    assert.ok(req.amplitude_db.every((v) => Number.isFinite(v) && v <= 0 && v >= -160), `call ${i} dBFS values`);
    assert.equal(typeof req.silence_seconds, 'number', `call ${i} silence_seconds`);
    assert.ok(!('location_lat' in req), `call ${i} has no location without a provider`);
  }
  // Every fixture frame was sent exactly once as new data (2 s = 20 frames per call).
  assert.equal(calls.length, Math.ceil(fixtureFrames / 20));
}

describe('detection loop against mock audio fixtures', () => {
  it('calm call: calls evaluate every window, forwards transcripts, never triggers', async () => {
    const f = fixture('calm_call');
    const { calls, of } = await run('calm_call');
    assertWellFormed(calls, f.amplitude_db.length);
    assert.equal(calls.length, 15);
    // rolling envelope grows by 20 frames per call
    assert.deepEqual(calls.slice(0, 3).map((c) => c.amplitude_db!.length), [20, 40, 60]);
    assert.deepEqual(
      calls.filter((c) => c.transcript).map((c) => c.transcript),
      f.transcripts.map((t) => t.text),
    );
    assert.ok(calls.every((c) => c.silence_seconds! < 2), 'no long silence in a calm call');
    assert.equal(of('trigger').length, 0);
    assert.equal(of('cancelled').length, 0);
    assert.equal(of('evaluated').length, 15);
    assert.deepEqual(of('stopped').map((e) => e.reason), ['exhausted']);
  });

  it('agitated then silence: on-device silence run grows and the trigger fires once', async () => {
    const f = fixture('agitated_then_silence');
    const { calls, of } = await run('agitated_then_silence');
    assertWellFormed(calls, f.amplitude_db.length);
    // silence (no voiced frame >= -35 dBFS) starts at 10 s and is tracked across windows
    assert.deepEqual(
      calls.map((c) => c.silence_seconds),
      [0, 0, 0, 0, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24],
    );
    // envelope keeps the last 30 s, so the agitated speech is still sent when silence is long
    assert.equal(calls[16].amplitude_db!.length, 300);
    assert.ok(calls[16].amplitude_db!.some((v) => v >= -12), 'loud speech still inside the window');
    const triggers = of('trigger');
    assert.equal(triggers.length, 1, 'later windows report the pending alert, not a new one');
    assert.equal(triggers[0].alertId, 'alert-1');
    assert.equal(triggers[0].dispatchAt, '2026-09-26T12:00:30+00:00');
    assert.equal(triggers[0].cancelWindowSeconds, 30);
    assert.equal(of('evaluated').length, calls.length, 'loop keeps listening after the trigger');
  });

  it('code word spoken: the window containing the phrase triggers', async () => {
    const { calls, events, of } = await run('codeword_spoken');
    const idx = calls.findIndex((c) => c.transcript?.includes(DEFAULT_MOCK_PHRASES.codeword));
    assert.equal(idx, 2, 'phrase at 5 s is sent with the 4-6 s window');
    assert.equal(calls[idx].transcript, `anyway ${DEFAULT_MOCK_PHRASES.codeword} see you later`);
    assert.equal(of('trigger').length, 1);
    // trigger is emitted right after the evaluate call that carried the code word
    const triggerPos = events.findIndex((e) => e.type === 'trigger');
    const evaluatedBefore = events.slice(0, triggerPos).filter((e) => e.type === 'evaluated').length;
    assert.equal(evaluatedBefore, idx + 1);
  });

  it('cancel word during countdown: trigger, then cancelled, then the envelope restarts', async () => {
    const { calls, events, of } = await run('cancel_during_countdown');
    assert.equal(calls[1].transcript, `oh by the way ${DEFAULT_MOCK_PHRASES.codeword}`);
    assert.equal(calls[2].transcript, `${DEFAULT_MOCK_PHRASES.cancelword} sorry never mind`);
    assert.deepEqual(
      events.filter((e) => e.type === 'trigger' || e.type === 'cancelled').map((e) => e.type),
      ['trigger', 'cancelled'],
    );
    assert.equal(of('cancelled')[0].alertId, of('trigger')[0].alertId);
    // after a cancel the loop forgets old audio so it cannot immediately re-fire the alert
    assert.equal(calls[3].amplitude_db!.length, 20);
  });

  it('substitutes the user-entered phrases into fixture transcripts', async () => {
    const backend = fakeBackend({ codeword: 'orange kite', cancelword: 'quiet harbor' });
    const events: LoopEvent[] = [];
    await createDetectionLoop({
      source: createFixtureSource(fixture('codeword_spoken'), { phrases: { codeword: 'orange kite', cancelword: 'quiet harbor' } }),
      evaluate: backend.evaluate,
      onEvent: (e) => events.push(e),
      sleep: async () => {},
    }).start();
    assert.ok(backend.calls.some((c) => c.transcript === 'anyway orange kite see you later'));
    assert.equal(events.filter((e) => e.type === 'trigger').length, 1);
  });

  it('includes location when a provider has a fix', async () => {
    const { calls } = await run('codeword_spoken', { location: { current: () => ({ lat: 42.34, lng: -71.09 }) } });
    assert.ok(calls.every((c) => c.location_lat === 42.34 && c.location_lng === -71.09));
  });

  it('stops when the backend says protection is not active (409)', async () => {
    const events: LoopEvent[] = [];
    let n = 0;
    await createDetectionLoop({
      source: createFixtureSource(fixture('calm_call')),
      evaluate: async () => {
        n++;
        throw new ApiError(409, 'protection not active');
      },
      onEvent: (e) => events.push(e),
      sleep: async () => {},
    }).start();
    assert.equal(n, 1);
    assert.deepEqual(events, [{ type: 'stopped', reason: 'protection_inactive' }]);
  });

  it('keeps listening through transient network errors', async () => {
    const backend = fakeBackend();
    const events: LoopEvent[] = [];
    let n = 0;
    await createDetectionLoop({
      source: createFixtureSource(fixture('codeword_spoken')),
      evaluate: (req) => (++n === 1 ? Promise.reject(new ApiError(0, 'offline')) : backend.evaluate(req)),
      onEvent: (e) => events.push(e),
      sleep: async () => {},
    }).start();
    assert.equal(events.filter((e) => e.type === 'error').length, 1);
    assert.equal(events.filter((e) => e.type === 'trigger').length, 1);
  });

  it('stop() ends a running loop promptly', async () => {
    const backend = fakeBackend();
    const events: LoopEvent[] = [];
    const loop = createDetectionLoop({
      source: createFixtureSource(fixture('calm_call')),
      evaluate: backend.evaluate,
      onEvent: (e) => events.push(e),
      intervalMs: 60_000, // real sleep: stop() must interrupt it
    });
    const done = loop.start();
    assert.equal(loop.running, true);
    loop.stop();
    await done;
    assert.equal(loop.running, false);
    assert.equal(backend.calls.length, 0);
    assert.deepEqual(events, [{ type: 'stopped', reason: 'stopped' }]);
  });

  it('reports a failing audio source (e.g. microphone permission denied)', async () => {
    const events: LoopEvent[] = [];
    let stopped = false;
    await createDetectionLoop({
      source: {
        start: async () => {
          throw new Error('Microphone permission was not granted.');
        },
        read: async () => null,
        stop: async () => {
          stopped = true;
        },
      },
      evaluate: fakeBackend().evaluate,
      onEvent: (e) => events.push(e),
      sleep: async () => {},
    }).start();
    assert.equal(events[0].type, 'error');
    assert.deepEqual(events[1], { type: 'stopped', reason: 'source_failed' });
    assert.ok(stopped, 'source resources released');
  });
});

/** Replays hand-written chunks (for pitch / ambient / voicedDb cases the JSON fixtures don't cover). */
function scripted(chunks: AudioChunk[]): AudioSource {
  let i = 0;
  return {
    start: async () => {
      i = 0;
    },
    read: async () => chunks[i++] ?? null,
    stop: async () => {},
  };
}
const steady = (n: number, db: number) => Array<number>(n).fill(db);
const chunk = (amplitudeDb: number[], extra: Partial<AudioChunk> = {}): AudioChunk => ({ amplitudeDb, frameMs: 100, ...extra });

async function runScripted(chunks: AudioChunk[], opts: { voicedDb?: number; windowSeconds?: number } = {}) {
  const backend = fakeBackend();
  await createDetectionLoop({ source: scripted(chunks), evaluate: backend.evaluate, onEvent: () => {}, sleep: async () => {}, ...opts }).start();
  return backend.calls;
}

describe('detection loop: pitch, ambient floor, calibrated speech level', () => {
  it('sends f0_hz aligned with amplitude_db once a chunk has pitch, zeros where it has none', async () => {
    const pitched = steady(20, 180);
    pitched[1] = NaN;
    pitched[2] = -5;
    const calls = await runScripted(
      [
        chunk(steady(20, -30)),
        chunk(steady(20, -30), { f0Hz: pitched }),
        chunk(steady(20, -30), { f0Hz: [200, 210] }), // wrong length: treated as no pitch
        chunk(steady(20, -30)),
      ],
      { windowSeconds: 3 },
    );
    assert.ok(!('f0_hz' in calls[0]), 'no pitch seen yet');
    for (const c of calls.slice(1)) assert.equal(c.f0_hz!.length, c.amplitude_db!.length);
    assert.deepEqual(calls[1].f0_hz, [...steady(10, 0), 180, 0, 0, ...steady(17, 180)]);
    assert.deepEqual(calls[2].f0_hz, [...steady(10, 180), ...steady(20, 0)], 'trimmed with the envelope');
    assert.deepEqual(calls[3].f0_hz, steady(30, 0));

    const { calls: fixtureCalls } = await run('calm_call');
    assert.ok(fixtureCalls.every((c) => !('f0_hz' in c)), 'sources without pitch never send f0_hz');
  });

  it('sends ambient_floor_db after a quiet 10 s window, not after a loud one', async () => {
    const loud = () => chunk(Array.from({ length: 20 }, (_, i) => (i % 2 ? -20 : -60)));
    const quiet = () => chunk(steady(20, -52));
    const calls = await runScripted([...Array(5)].map(loud).concat([...Array(5)].map(quiet), [...Array(5)].map(loud)));
    assert.ok(calls.slice(0, 9).every((c) => !('ambient_floor_db' in c)), 'loud first window, then a partial quiet one');
    assert.deepEqual(calls.slice(9).map((c) => c.ambient_floor_db), steady(6, -52), 'loud window afterwards keeps the floor');
  });

  it('voicedDb (calibrated baseline) moves the speech boundary for the silence run and ambient floor', async () => {
    const chunks = [...Array(5)].map(() => chunk(steady(20, -40)));
    const byDefault = await runScripted(chunks);
    assert.deepEqual(byDefault.map((c) => c.silence_seconds), [2, 4, 6, 8, 10], '-40 dBFS is below the default -35');
    assert.equal(byDefault[4].ambient_floor_db, -40);
    const calibrated = await runScripted(chunks, { voicedDb: -45 });
    assert.deepEqual(calibrated.map((c) => c.silence_seconds), [0, 0, 0, 0, 0], 'a quiet talker: -40 dBFS is speech');
    assert.ok(!('ambient_floor_db' in calibrated[4]));
  });
});

describe('detection loop offline', () => {
  const offline = () => new ApiError(0, 'Cannot reach the server.');

  /** Fails the first `down` evaluate calls with `error`, then answers like the backend. Records every attempt. */
  function flaky(down: number, error: () => Error = offline) {
    const backend = fakeBackend();
    const sent: EvaluateRequest[] = [];
    const evaluate = async (req: EvaluateRequest) => {
      sent.push(structuredClone(req));
      if (sent.length <= down) throw error();
      return backend.evaluate(req);
    };
    return { sent, evaluate };
  }

  function start(name: string, net: ReturnType<typeof flaky>, onEvent?: (e: LoopEvent, loop: DetectionLoop) => void) {
    const events: LoopEvent[] = [];
    const loop = createDetectionLoop({
      source: createFixtureSource(fixture(name)),
      evaluate: net.evaluate,
      onEvent: (e) => {
        events.push(e);
        onEvent?.(e, loop);
      },
      phrases: DEFAULT_MOCK_PHRASES,
      offlineCountdownSeconds: 20,
      sleep: async () => {},
    });
    const of = <T extends LoopEvent['type']>(type: T) => events.filter((e) => e.type === type) as Extract<LoopEvent, { type: T }>[];
    return { events, done: loop.start(), of };
  }

  it('code word while offline: one local countdown, and the carried transcript reaches the server once back online', async () => {
    const net = flaky(4); // 0-8 s unreachable
    const { events, done, of } = start('codeword_spoken', net);
    await done;
    assert.deepEqual(of('offline_trigger'), [{ type: 'offline_trigger', countdownSeconds: 20 }], 'not repeated while pending');
    const pos = events.findIndex((e) => e.type === 'offline_trigger');
    assert.equal(events.slice(0, pos).filter((e) => e.type === 'error').length, 3, 'raised by the attempt that carried the code word');
    // nothing transcribed is lost while offline
    assert.equal(net.sent[4].transcript, `hi, yeah, it is me anyway ${DEFAULT_MOCK_PHRASES.codeword} see you later`);
    assert.equal(net.sent[5].transcript, undefined, 'carry cleared once the server has it');
    // the server's fusion engine makes the real decision
    assert.equal(of('trigger').length, 1);
    assert.ok(events.findIndex((e) => e.type === 'trigger') > events.findIndex((e) => e.type === 'evaluated'));
  });

  it('server errors carry the transcript too, but only an unreachable server starts the local countdown', async () => {
    const net = flaky(4, () => new ApiError(500, 'Internal Server Error'));
    const { done, of } = start('codeword_spoken', net);
    await done;
    assert.equal(of('offline_trigger').length, 0);
    assert.ok(net.sent[4].transcript?.includes(DEFAULT_MOCK_PHRASES.codeword));
    assert.equal(of('trigger').length, 1);
  });

  it('cancel word heard offline: offline_cancelled and the code word is never re-sent', async () => {
    const net = flaky(3); // 0-6 s unreachable: code word at 2.5 s, cancel word at 5 s
    const { events, done, of } = start('cancel_during_countdown', net);
    await done;
    assert.deepEqual(
      events.filter((e) => e.type.startsWith('offline')).map((e) => e.type),
      ['offline_trigger', 'offline_cancelled'],
    );
    assert.equal(net.sent[2].transcript, `${DEFAULT_MOCK_PHRASES.cancelword} sorry never mind`, 'carried code word dropped');
    assert.ok(net.sent.slice(2).every((c) => !c.transcript?.includes(DEFAULT_MOCK_PHRASES.codeword)));
    assert.equal(of('trigger').length, 0);
  });

  it('cancelOffline() (the UI cancel button) does the same', async () => {
    const net = flaky(4);
    const { events, done, of } = start('codeword_spoken', net, (e, loop) => {
      if (e.type === 'offline_trigger') loop.cancelOffline();
    });
    await done;
    const kinds = events.map((e) => e.type);
    assert.equal(kinds[kinds.indexOf('offline_trigger') + 1], 'offline_cancelled');
    assert.equal(of('offline_cancelled').length, 1);
    assert.ok(net.sent.slice(3).every((c) => !c.transcript?.includes(DEFAULT_MOCK_PHRASES.codeword)));
    assert.equal(of('trigger').length, 0);
  });

  it('cancelOffline() without a pending offline trigger is a no-op', async () => {
    const events: LoopEvent[] = [];
    const loop = createDetectionLoop({
      source: createFixtureSource(fixture('calm_call')),
      evaluate: fakeBackend().evaluate,
      onEvent: (e) => events.push(e),
      sleep: async () => {},
    });
    loop.cancelOffline();
    assert.deepEqual(events, []);
  });
});
