// On-device speech-to-text for the web build: Vosk (Kaldi compiled to WebAssembly, via vosk-browser)
// running in a Web Worker. Audio stays in the browser; only the recognised text comes back.
//
// The model is the .tar.gz written by `npm run fetch-model` into public/. vosk-browser unpacks it into
// IndexedDB (IDBFS) under a key derived from this URL and skips the download on later loads, so after
// the first load it works offline. Keep the URL stable: a blob: URL would change the key every time.
//
// vosk-browser itself (~5.8 MB, WASM inlined) is a separate chunk loaded on demand, not part of the main
// bundle. That chunk comes from the server, so prewarmVosk() fetches it early while the page is online.
import type { Model } from 'vosk-browser';

export const VOSK_MODEL_URL = '/models/vosk-model-small-en-us-0.15.tar.gz';

export interface VoskRecognizer {
  /** Mono PCM in -1..1 at the sample rate the recognizer was created with. */
  accept(samples: Float32Array): void;
  close(): void;
}

let voskPromise: Promise<typeof import('vosk-browser')> | null = null;
let modelPromise: Promise<Model> | null = null;

/** Loads the vosk-browser code (not the model) once per page. A failed load is retried next time. */
export function prewarmVosk(): Promise<typeof import('vosk-browser')> {
  voskPromise ??= import('vosk-browser').catch((err) => {
    voskPromise = null;
    throw err;
  });
  return voskPromise;
}

/** One model per page, shared by calibration and every session. A failed load is retried next time. */
function loadModel(): Promise<Model> {
  modelPromise ??= prewarmVosk()
    .then(
      (vosk) =>
        new Promise<Model>((resolve, reject) => {
          const model = new vosk.Model(VOSK_MODEL_URL, -1); // log level -1: warnings and errors only
          const fail = (reason?: string) => {
            if (model.ready) return;
            // Model.terminate() can't shut down a worker whose model never loaded.
            (model as unknown as { worker: Worker }).worker.terminate();
            reject(new Error(reason || `Vosk model did not load from ${VOSK_MODEL_URL} (npm run fetch-model)`));
          };
          // Not createModel(): it never settles on failure (the worker reports an 'error' event, not load:false).
          model.on('load', (m) => (m.event === 'load' && m.result ? resolve(model) : fail()));
          model.on('error', (m) => fail(m.event === 'error' ? m.error : undefined));
        }),
    )
    .catch((err) => {
      modelPromise = null;
      throw err;
    });
  return modelPromise;
}

/**
 * Full-vocabulary recognizer that reports each final result. Waits for the model (the first load
 * downloads ~40 MB); rejects if it can't load. Any sample rate works: Kaldi resamples to the model's 16 kHz.
 */
export async function createVoskRecognizer(
  sampleRate: number,
  onFinalText: (text: string) => void,
): Promise<VoskRecognizer> {
  const model = await loadModel();
  const rec = new model.KaldiRecognizer(sampleRate);
  rec.on('result', (m) => {
    const text = m.event === 'result' ? m.result.text.trim() : '';
    if (text) onFinalText(text);
  });
  rec.on('error', (m) => console.warn('[Vosk]', m.event === 'error' ? m.error : m));
  return {
    accept: (samples) => rec.acceptWaveformFloat(samples, sampleRate),
    close: () => rec.remove(),
  };
}
