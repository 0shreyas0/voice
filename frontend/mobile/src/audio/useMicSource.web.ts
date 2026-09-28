// Browser microphone source, entirely on-device: raw audio never leaves the browser. A Web Audio
// AnalyserNode gives the level (RMS -> dBFS) and YIN pitch every 100 ms, and the same PCM is fed through an
// AudioWorklet to Vosk (voskRecognizer.ts, WebAssembly) for the transcript, so code words are recognised
// offline. Only the text and the dB / pitch envelopes go on to the backend (via the detection loop). If the
// speech model can't load, levels and pitch keep running without a transcript.
// getUserMedia needs a secure context (https or http://localhost).
import { useEffect, useMemo } from 'react';
import type { AudioSource } from '../detection/loop';
import { createVoskRecognizer, prewarmVosk, type VoskRecognizer } from './voskRecognizer';
import { yinPitch } from './yinPitch';

const FRAME_MS = 100;
/** Frames quieter than this get no pitch estimate (0 = unvoiced). */
const PITCH_MIN_DB = -60;

// Runs on the audio thread: batches the first input channel into 4096-sample blocks for the recognizer.
const PCM_TAP_WORKLET = `
class PcmTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) {
        this.port.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(4096);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-tap', PcmTap);
`;

export const micTranscriptSupported = typeof WebAssembly === 'object' && typeof AudioContext === 'function';

/** Streams the input's PCM to onSamples: AudioWorklet (module from an in-memory Blob URL), else ScriptProcessor. */
async function tapPcm(ctx: AudioContext, input: AudioNode, onSamples: (samples: Float32Array) => void) {
  // Processing nodes only run when they lead to the destination; a muted gain keeps them silent.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  mute.connect(ctx.destination);
  try {
    const url = URL.createObjectURL(new Blob([PCM_TAP_WORKLET], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(ctx, 'pcm-tap');
    node.port.onmessage = (e: MessageEvent<Float32Array>) => onSamples(e.data);
    input.connect(node).connect(mute);
  } catch {
    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => onSamples(e.inputBuffer.getChannelData(0));
    input.connect(node).connect(mute);
  }
}

function createWebMicSource(): AudioSource {
  let frames: number[] = [];
  let pitches: number[] = [];
  let heard: string[] = [];
  let latest: number | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let recognizer: VoskRecognizer | null = null;
  let webRec: any = null;

  // Runs in the background so metering starts at once; the first model load can take a while.
  async function startTranscription(audio: AudioContext, input: AudioNode) {
    try {
      const rec = await createVoskRecognizer(audio.sampleRate, (text) => heard.push(text));
      if (ctx !== audio) return rec.close(); // stopped while the model was loading
      recognizer = rec;
      await tapPcm(audio, input, (samples) => rec.accept(samples));
    } catch (err) {
      if (ctx === audio) console.warn('[Vosk] On-device transcription unavailable; levels and pitch only:', err);
    }
  }

  return {
    async start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access needs https or http://localhost in this browser.');
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ctx = new AudioContext();
      await ctx.resume();
      const input = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      input.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const sampleRate = ctx.sampleRate;
      frames = [];
      pitches = [];
      heard = [];

      // 1. Browser Web Speech Recognition (instant live transcript)
      const SpeechRecognition =
        typeof window !== 'undefined'
          ? (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
            (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).webkitSpeechRecognition
          : null;

      webRec = null;
      if (SpeechRecognition) {
        try {
          webRec = new SpeechRecognition();
          webRec.continuous = true;
          webRec.interimResults = true;
          webRec.lang = 'en-US';
          webRec.onresult = (e: any) => {
            for (let i = e.resultIndex; i < e.results.length; ++i) {
              const text = e.results[i][0]?.transcript;
              if (text && typeof text === 'string') {
                heard.push(text);
              }
            }
          };
          webRec.onerror = () => {};
          webRec.onend = () => {
            if (timer) {
              try {
                webRec?.start();
              } catch {}
            }
          };
          webRec.start();
        } catch (e) {
          console.warn('[WebSpeech] Fallback to Vosk:', e);
        }
      }

      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        latest = rms > 0 ? Math.max(-160, 20 * Math.log10(rms)) : -160;
        frames.push(latest);
        pitches.push(latest >= PITCH_MIN_DB ? yinPitch(buf, sampleRate) : 0);
      }, FRAME_MS);

      if (micTranscriptSupported) void startTranscription(ctx, input);
      else if (!SpeechRecognition) console.warn('[Speech] Live speech recognition is unavailable; levels and pitch only.');
    },
    async read() {
      const amplitudeDb = frames;
      const f0Hz = pitches;
      const transcript = heard.join(' ').trim();
      frames = [];
      pitches = [];
      heard = [];
      return transcript
        ? { amplitudeDb, frameMs: FRAME_MS, f0Hz, transcript }
        : { amplitudeDb, frameMs: FRAME_MS, f0Hz };
    },
    level() {
      return timer ? latest : null;
    },
    async stop() {
      latest = null;
      if (timer) clearInterval(timer);
      timer = null;
      try {
        webRec?.stop();
      } catch {}
      webRec = null;
      recognizer?.close();
      recognizer = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      const audio = ctx;
      ctx = null; // before awaiting, so a model that finishes loading now sees the session is over
      await audio?.close().catch(() => {});
    },
  };
}

export function useMicSource(): AudioSource {
  // Fetch Vosk's code chunk (not the model) now, so a session started after going offline still has it.
  useEffect(() => {
    if (micTranscriptSupported) prewarmVosk().catch(() => {}); // start() retries and warns if it's still missing
  }, []);
  return useMemo(createWebMicSource, []);
}
