// Browser microphone source: Web Audio AnalyserNode for real-time levels and acoustic features (pitch,
// vocal stress, and prolonged silence) + MediaRecorder for server-side audio transcription & keyword spotting.
// Works seamlessly in all browsers (Brave, Chrome, Safari, Firefox).
import { useMemo } from 'react';
import type { AudioChunk, AudioSource } from '../detection/loop';

const FRAME_MS = 100;
const VOICED_DB = -35;
const BREATH_DB = -50;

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

export const micTranscriptSupported = true;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = (reader.result as string) || '';
      const base64 = dataUrl.split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

function detectPitch(buffer: Float32Array, sampleRate: number): number | null {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  const rms = Math.sqrt(sum / buffer.length);
  if (rms < 0.015) return null; // unvoiced / silence

  const minPeriod = Math.floor(sampleRate / 450); // ~450 Hz max human voice
  const maxPeriod = Math.floor(sampleRate / 80); // ~80 Hz min human voice
  let bestR = 0;
  let bestPeriod = -1;

  for (let period = minPeriod; period <= maxPeriod; period++) {
    let r = 0;
    for (let i = 0; i < buffer.length - period; i++) {
      r += buffer[i] * buffer[i + period];
    }
    r = r / (buffer.length - period);
    if (r > bestR) {
      bestR = r;
      bestPeriod = period;
    }
  }
  if (bestPeriod > 0 && bestR > 0.35 * (sum / buffer.length)) {
    return Math.round(sampleRate / bestPeriod);
  }
  return null;
}

function createWebMicSource(): AudioSource {
  let frames: number[] = [];
  let heard: string[] = [];
  let latest: number | null = null;
  let latestPitch: number | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let recognition: Recognition | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let audioChunks: Blob[] = [];
  let recordingMimeType = 'audio/webm';
  let listening = false;

  let silentFrames = 0;
  let recentPitches: number[] = [];
  let recentVoicedDb: number[] = [];
  let breathCount = 0;
  let liveStress = 0;

  return {
    async start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access needs https or http://localhost in this browser.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false, // keep natural vocal nuances for stress detection
          autoGainControl: true,
        },
      });

      ctx = new AudioContext();
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);

      frames = [];
      heard = [];
      audioChunks = [];
      silentFrames = 0;
      recentPitches = [];
      recentVoicedDb = [];
      breathCount = 0;
      liveStress = 0;

      // Start MediaRecorder for capturing real audio chunks to send to backend STT
      if (typeof MediaRecorder !== 'undefined') {
        const preferred = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
        const supported = preferred.find((p) => MediaRecorder.isTypeSupported(p)) || '';
        recordingMimeType = supported || 'audio/webm';
        try {
          mediaRecorder = new MediaRecorder(stream, supported ? { mimeType: supported } : undefined);
          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) audioChunks.push(e.data);
          };
          mediaRecorder.start(250); // collect small slices
        } catch (err) {
          console.warn('[MediaRecorder] Start error:', err);
        }
      }

      // Continuous 100ms acoustic frame sampling: RMS dBFS + Pitch Autocorrelation
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        latest = rms > 0 ? Math.max(-160, 20 * Math.log10(rms)) : -160;
        frames.push(latest);

        const pitch = detectPitch(buf, ctx?.sampleRate || 44100);
        latestPitch = pitch;

        if (latest >= VOICED_DB) {
          silentFrames = 0;
          recentVoicedDb.push(latest);
          if (recentVoicedDb.length > 30) recentVoicedDb.shift();
          if (pitch) {
            recentPitches.push(pitch);
            if (recentPitches.length > 20) recentPitches.shift();
          }
        } else {
          silentFrames++;
          if (latest >= BREATH_DB) breathCount++;
        }

        // Live Vocal Stress computation:
        // 1. Loudness level & variability (volume jumps)
        // 2. Pitch jitter / frequency micro-tremors (unstable fundamental frequency)
        if (recentVoicedDb.length >= 5) {
          const meanDb = recentVoicedDb.reduce((a, b) => a + b, 0) / recentVoicedDb.length;
          const loudnessStress = Math.min(Math.max((meanDb - (-30)) / 20, 0), 1);

          let pitchJitter = 0;
          if (recentPitches.length >= 4) {
            let diffSum = 0;
            for (let i = 1; i < recentPitches.length; i++) {
              diffSum += Math.abs(recentPitches[i] - recentPitches[i - 1]);
            }
            const avgDiff = diffSum / (recentPitches.length - 1);
            pitchJitter = Math.min(avgDiff / 45, 1); // >45Hz jumps indicate voice crack / strain
          }

          liveStress = Math.round((0.5 * loudnessStress + 0.5 * pitchJitter) * 100) / 100;
        } else {
          liveStress = 0;
        }
      }, FRAME_MS);

      listening = true;

      // Also run browser SpeechRecognition if available in Chrome/Safari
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
        rec.onend = () => {
          if (listening && recognition === rec) {
            try {
              rec.start();
            } catch {}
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

    async read(): Promise<AudioChunk | null> {
      const amplitudeDb = frames;
      const transcript = heard.join(' ').trim();
      frames = [];
      heard = [];

      let audioBase64: string | undefined = undefined;
      if (audioChunks.length > 0) {
        try {
          const blob = new Blob(audioChunks, { type: recordingMimeType });
          audioChunks = [];
          if (blob.size > 200) {
            audioBase64 = await blobToBase64(blob);
          }
        } catch (e) {
          console.warn('[AudioRead] Blob conversion failed:', e);
        }
      }

      const chunk: AudioChunk = {
        amplitudeDb,
        frameMs: FRAME_MS,
        stress: liveStress,
        breathing: breathCount > 3 ? 0.6 : 0.0,
      };

      if (transcript) chunk.transcript = transcript;
      if (audioBase64) {
        chunk.audioBase64 = audioBase64;
        chunk.audioMimeType = recordingMimeType;
      }

      breathCount = 0;
      return chunk;
    },

    level() {
      return timer ? latest : null;
    },

    telemetry() {
      return listening
        ? {
            stress: liveStress,
            silenceSeconds: Math.round((silentFrames * FRAME_MS) / 100) / 10,
            pitchHz: latestPitch,
          }
        : null;
    },

    async stop() {
      listening = false;
      latest = null;
      latestPitch = null;
      liveStress = 0;
      if (timer) clearInterval(timer);
      timer = null;

      try {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
          mediaRecorder.stop();
        }
      } catch {}
      mediaRecorder = null;
      audioChunks = [];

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
