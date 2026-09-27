// Platform-independent detection loop (G.13). No React / Expo imports: runs in the app and in Node tests.
//
// Locked hybrid decision (MASTER_PROMPT §13 #4): on-device we meter the microphone level and run a
// simple dB voice-activity check to track the current silence run; every ~2 s we send the recent
// metering envelope (+ silence run, transcript, location) to POST /api/detection/evaluate. The server
// extracts stress/breathing, matches the code/cancel word and runs the deterministic fusion engine.
// The app never decides to trigger an alert itself.

import { ApiError, type EvaluateRequest, type EvaluateResponse } from '../api/client';

export interface AudioChunk {
  /** Metering values in dBFS (-160..0), one per frame, captured since the previous read. */
  amplitudeDb: number[];
  frameMs: number;
  /** Speech-to-text captured since the previous read, if the platform provides it. */
  transcript?: string;
  /** Raw audio bytes in base64 format for server-side STT / keyword spotting. */
  audioBase64?: string;
  audioMimeType?: string;
  /** Client-side detected vocal stress score (0..1). */
  stress?: number;
  /** Client-side detected breathing irregularity score (0..1). */
  breathing?: number;
}

export interface AudioSource {
  start(): Promise<void>;
  /** Returns what was captured since the last read, or null when the source is exhausted (fixtures). */
  read(): Promise<AudioChunk | null>;
  stop(): Promise<void>;
  /** Latest level in dBFS for UI metering (not used by the loop). null when not capturing. */
  level?(): number | null;
  /** Live acoustic telemetry (stress, silence seconds, pitch, etc.) */
  telemetry?(): { stress: number; silenceSeconds: number; pitchHz: number | null } | null;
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
  | { type: 'stopped'; reason: StopReason };

/** Frames at or above this level count as speech. Same boundary as the server's audio_features.VOICED_DB. */
export const VOICED_DB = -35;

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
}

export interface DetectionLoop {
  /** Runs until stop(), source exhaustion, or protection being turned off. Resolves when finished. */
  start(): Promise<void>;
  stop(): void;
  /** Forget the buffered envelope and silence run (after an alert is cancelled, so the same audio can't re-fire it). */
  reset(): void;
  readonly running: boolean;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function cleanDb(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return -160;
  return round1(Math.min(0, Math.max(-160, value)));
}

export function createDetectionLoop(opts: LoopOptions): DetectionLoop {
  const intervalMs = opts.intervalMs ?? 2000;
  const windowSeconds = opts.windowSeconds ?? 30;

  let running = false;
  let stopRequested = false;
  let envelope: number[] = [];
  let silentFrames = 0;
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
    silentFrames = 0;
  }

  function buildRequest(chunk: AudioChunk): EvaluateRequest {
    const frames = chunk.amplitudeDb.map(cleanDb);
    for (const db of frames) silentFrames = db >= VOICED_DB ? 0 : silentFrames + 1;
    const maxFrames = Math.max(1, Math.round((windowSeconds * 1000) / chunk.frameMs));
    envelope = envelope.concat(frames).slice(-maxFrames);

    const request: EvaluateRequest = {
      amplitude_db: envelope.slice(),
      frame_ms: chunk.frameMs,
      silence_seconds: round1((silentFrames * chunk.frameMs) / 1000),
    };
    if (chunk.stress !== undefined) request.stress = chunk.stress;
    if (chunk.breathing !== undefined) request.breathing = chunk.breathing;
    const transcript = chunk.transcript?.trim();
    if (transcript) request.transcript = transcript;
    if (chunk.audioBase64) request.audio_base64 = chunk.audioBase64;
    if (chunk.audioMimeType) request.audio_mime_type = chunk.audioMimeType;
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
          opts.onEvent({ type: 'error', error: err }); // transient (network etc.) — keep listening
          continue;
        }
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
    get running() {
      return running;
    },
  };
}
