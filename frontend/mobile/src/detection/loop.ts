// Platform-independent detection loop (G.13). No React / Expo imports: runs in the app and in Node tests.
//
// Locked hybrid decision (MASTER_PROMPT §13 #4): on-device we meter the microphone level and run a
// simple dB voice-activity check to track the current silence run; every ~2 s we send the recent
// metering envelope (+ pitch, ambient floor, silence run, transcript, location) to
// POST /api/detection/evaluate. The server extracts stress/breathing, matches the code/cancel word and
// runs the deterministic fusion engine. The app never decides to trigger an alert itself.
//
// Offline: transcript that could not be sent is carried into the next request, so a code word spoken
// while offline still reaches the fusion engine once the phone is back online. Meanwhile the code word
// is spotted on-device only to show a local countdown ('offline_trigger'); the phone sends nothing itself.

import { ApiError, type EvaluateRequest, type EvaluateResponse } from '../api/client';
import { createAmbientTracker, type AmbientTracker } from './ambientFloor';
import { phraseInTranscript } from './phraseMatch';

export interface AudioChunk {
  /** Metering values in dBFS (-160..0), one per frame, captured since the previous read. */
  amplitudeDb: number[];
  frameMs: number;
  /** Speech-to-text captured since the previous read, if the platform provides it. */
  transcript?: string;
  /** Pitch per frame in Hz, aligned 1:1 with amplitudeDb; 0 = unvoiced. Only sources that see PCM provide it. */
  f0Hz?: number[];
}

export interface AudioSource {
  start(): Promise<void>;
  /** Returns what was captured since the last read, or null when the source is exhausted (fixtures). */
  read(): Promise<AudioChunk | null>;
  stop(): Promise<void>;
  /** Latest level in dBFS for UI metering (not used by the loop). null when not capturing. */
  level?(): number | null;
}

export interface LocationProvider {
  current(): { lat: number; lng: number } | null;
}

export type StopReason = 'stopped' | 'exhausted' | 'protection_inactive' | 'source_failed';

export type LoopEvent =
  | { type: 'evaluated'; request: EvaluateRequest; response: EvaluateResponse }
  | { type: 'trigger'; alertId: string; dispatchAt: string | null; cancelWindowSeconds: number | null }
  | { type: 'cancelled'; alertId: string }
  | { type: 'error'; error: unknown }
  | { type: 'stopped'; reason: StopReason }
  /** Code word heard on-device while the server is unreachable: local countdown only. */
  | { type: 'offline_trigger'; countdownSeconds: number }
  | { type: 'offline_cancelled' };

/** Frames at or above this level count as speech. Same boundary as the server's audio_features.VOICED_DB. */
export const VOICED_DB = -35;

/** Bound on transcript carried across failed evaluate calls. */
const MAX_CARRY_CHARS = 2000;

export interface LoopOptions {
  source: AudioSource;
  evaluate: (body: EvaluateRequest) => Promise<EvaluateResponse>;
  onEvent: (event: LoopEvent) => void;
  location?: LocationProvider;
  /** Time between evaluate calls. */
  intervalMs?: number;
  /** Length of the rolling metering envelope sent to the server. */
  windowSeconds?: number;
  /** Injectable for tests (e.g. `async () => {}` to replay fixtures instantly). */
  sleep?: (ms: number) => Promise<void>;
  /** Speech boundary for the silence run and the ambient floor (the calibrated baseline's voiced_db). */
  voicedDb?: number;
  /** The user's phrases, spotted on-device only while the server is unreachable. */
  phrases?: { codeword?: string | null; cancelword?: string | null };
  /** Length of the local countdown after an offline code word. */
  offlineCountdownSeconds?: number;
}

export interface DetectionLoop {
  /** Runs until stop(), source exhaustion, or protection being turned off. Resolves when finished. */
  start(): Promise<void>;
  stop(): void;
  /** Forget the buffered envelope, pitch, silence run and carried transcript (after an alert is cancelled, so the same audio can't re-fire it). */
  reset(): void;
  /** Call off a pending offline trigger, like the cancel word: the carried transcript is dropped. */
  cancelOffline(): void;
  readonly running: boolean;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function cleanDb(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return -160;
  return round1(Math.min(0, Math.max(-160, value)));
}

function cleanHz(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? round1(value) : 0;
}

export function createDetectionLoop(opts: LoopOptions): DetectionLoop {
  const intervalMs = opts.intervalMs ?? 2000;
  const windowSeconds = opts.windowSeconds ?? 30;
  const voicedDb = opts.voicedDb ?? VOICED_DB;

  let running = false;
  let stopRequested = false;
  let envelope: number[] = [];
  let pitch: number[] = []; // lockstep with envelope; 0 where the source gave no pitch
  let hasPitch = false; // f0_hz is sent once any chunk in this run provided it
  let silentFrames = 0;
  let ambient: AmbientTracker | null = null;
  let carried = ''; // transcript the server has not received yet
  let offlinePending = false;
  let wake: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const sleep =
    opts.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, ms);
      }));

  function reset() {
    envelope = [];
    pitch = [];
    silentFrames = 0;
    carried = '';
  }

  function cancelOffline() {
    if (!offlinePending) return;
    offlinePending = false;
    carried = '';
    opts.onEvent({ type: 'offline_cancelled' });
  }

  function buildRequest(chunk: AudioChunk): EvaluateRequest {
    const frames = chunk.amplitudeDb.map(cleanDb);
    const f0 = chunk.f0Hz?.length === frames.length ? chunk.f0Hz.map(cleanHz) : null;
    if (f0) hasPitch = true;
    for (const db of frames) silentFrames = db >= voicedDb ? 0 : silentFrames + 1;
    const maxFrames = Math.max(1, Math.round((windowSeconds * 1000) / chunk.frameMs));
    envelope = envelope.concat(frames).slice(-maxFrames);
    pitch = pitch.concat(f0 ?? frames.map(() => 0)).slice(-maxFrames);
    ambient ??= createAmbientTracker({ frameMs: chunk.frameMs, voicedDb });
    ambient.push(frames);

    const request: EvaluateRequest = {
      amplitude_db: envelope.slice(),
      frame_ms: chunk.frameMs,
      silence_seconds: round1((silentFrames * chunk.frameMs) / 1000),
    };
    if (hasPitch) request.f0_hz = pitch.slice();
    const floor = ambient.floorDb();
    if (floor !== null) request.ambient_floor_db = floor;

    const heard = chunk.transcript?.trim() ?? '';
    // Cancel word while an offline trigger is pending: drop the carried code word before it is re-sent.
    if (offlinePending && heard && phraseInTranscript(opts.phrases?.cancelword, heard)) cancelOffline();
    const transcript = `${carried} ${heard}`.trim().slice(-MAX_CARRY_CHARS);
    if (transcript) request.transcript = transcript;
    const loc = opts.location?.current();
    if (loc) {
      request.location_lat = loc.lat;
      request.location_lng = loc.lng;
    }
    return request;
  }

  async function start() {
    if (running) return;
    running = true;
    stopRequested = false;
    hasPitch = false;
    offlinePending = false;
    reset();
    let reason: StopReason = 'stopped';
    try {
      await opts.source.start();
      while (!stopRequested) {
        await sleep(intervalMs);
        if (stopRequested) break;

        const chunk = await opts.source.read();
        if (!chunk) {
          reason = 'exhausted';
          break;
        }
        const request = buildRequest(chunk);

        let response: EvaluateResponse;
        try {
          response = await opts.evaluate(request);
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            reason = 'protection_inactive';
            break;
          }
          carried = request.transcript ?? ''; // re-sent with the next request
          opts.onEvent({ type: 'error', error: err }); // transient (network etc.) — keep listening
          const unreachable = err instanceof ApiError && err.status === 0;
          if (unreachable && !offlinePending && phraseInTranscript(opts.phrases?.codeword, carried)) {
            offlinePending = true;
            opts.onEvent({ type: 'offline_trigger', countdownSeconds: opts.offlineCountdownSeconds ?? 30 });
          }
          continue;
        }
        carried = '';
        offlinePending = false; // the server has the transcript now and decides
        opts.onEvent({ type: 'evaluated', request, response });

        if (response.cancelled_alert_id) {
          reset();
          opts.onEvent({ type: 'cancelled', alertId: response.cancelled_alert_id });
        }
        if (response.trigger && response.alert_event_id) {
          opts.onEvent({
            type: 'trigger',
            alertId: response.alert_event_id,
            dispatchAt: response.dispatch_at,
            cancelWindowSeconds: response.cancel_window_seconds,
          });
        }
      }
    } catch (err) {
      // source.start()/read() failed (e.g. microphone permission denied)
      reason = 'source_failed';
      opts.onEvent({ type: 'error', error: err });
    } finally {
      await opts.source.stop().catch(() => {}); // also releases anything a failed start() acquired
      running = false;
      opts.onEvent({ type: 'stopped', reason });
    }
  }

  function stop() {
    stopRequested = true;
    if (timer) clearTimeout(timer);
    wake?.();
  }

  return {
    start,
    stop,
    reset,
    cancelOffline,
    get running() {
      return running;
    },
  };
}
