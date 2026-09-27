// Browser microphone source: Web Audio AnalyserNode for levels (RMS -> dBFS every 100 ms) and the
// Web Speech API (SpeechRecognition / webkitSpeechRecognition) for the transcript when available.
// getUserMedia needs a secure context (https or http://localhost).
import { useMemo } from 'react';
import type { AudioSource } from '../detection/loop';

const FRAME_MS = 100;

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

function speechRecognitionCtor(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const micTranscriptSupported = speechRecognitionCtor() !== null;

function createWebMicSource(): AudioSource {
  let frames: number[] = [];
  let heard: string[] = [];
  let latest: number | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let recognition: Recognition | null = null;
  let listening = false;

  return {
    async start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access needs https or http://localhost in this browser.');
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ctx = new AudioContext();
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      frames = [];
      heard = [];
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        latest = rms > 0 ? Math.max(-160, 20 * Math.log10(rms)) : -160;
        frames.push(latest);
      }, FRAME_MS);

      listening = true;
      const Ctor = speechRecognitionCtor();
      if (Ctor) {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || 'en-US';
        rec.onresult = (e) => {
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const text = e.results[i][0]?.transcript;
            if (text) heard.push(text);
          }
        };
        rec.onerror = (e) => {
          if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') recognition = null;
        };
        // Browsers end recognition after a pause; keep it going for the whole session.
        rec.onend = () => {
          if (listening && recognition === rec) {
            try {
              rec.start();
            } catch {
              /* already started */
            }
          }
        };
        recognition = rec;
        try {
          rec.start();
        } catch {
          recognition = null;
        }
      }
    },
    async read() {
      const amplitudeDb = frames;
      const transcript = heard.join(' ').trim();
      frames = [];
      heard = [];
      return transcript ? { amplitudeDb, frameMs: FRAME_MS, transcript } : { amplitudeDb, frameMs: FRAME_MS };
    },
    level() {
      return timer ? latest : null;
    },
    async stop() {
      listening = false;
      latest = null;
      if (timer) clearInterval(timer);
      timer = null;
      recognition?.stop();
      recognition = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      await ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}

export function useMicSource(): AudioSource {
  return useMemo(createWebMicSource, []);
}
