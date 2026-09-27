// Native (iOS/Android) microphone & speech recognition source via expo-speech-recognition + expo-audio.
// Continuously transcribes speech on-device and meters sound levels for real-time distress detection.
import { useMemo } from 'react';
import {
  ExpoSpeechRecognitionModule,
  type ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import type { AudioSource } from '../detection/loop';

const FRAME_MS = 100;

export const micTranscriptSupported = true;

export function useMicSource(): AudioSource {
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });

  return useMemo<AudioSource>(() => {
    let frames: number[] = [];
    let heard: string[] = [];
    let latest: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let listening = false;
    let resultSub: { remove: () => void } | null = null;
    let errorSub: { remove: () => void } | null = null;
    let endSub: { remove: () => void } | null = null;

    const startSpeechEngine = async () => {
      try {
        const state = await ExpoSpeechRecognitionModule.getStateAsync?.().catch(() => 'inactive');
        if (state === 'recognizing') return;

        ExpoSpeechRecognitionModule.start({
          lang: 'en-US',
          interimResults: true,
          continuous: true,
          requiresOnDeviceRecognition: false,
          addsPunctuation: false,
        });
      } catch (err) {
        console.warn('[SpeechRec] Native recognizer start:', err);
      }
    };

    return {
      async start() {
        listening = true;
        frames = [];
        heard = [];

        // 1. Request native speech recognition and microphone permissions
        try {
          await ExpoSpeechRecognitionModule.requestPermissionsAsync?.();
        } catch (e) {
          console.warn('[SpeechRec] Permission request error:', e);
        }

        const micPerm = await requestRecordingPermissionsAsync();
        if (!micPerm.granted) {
          throw new Error('Microphone permission was not granted.');
        }

        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });

        // 2. Start native audio recorder for continuous metering
        try {
          await recorder.prepareToRecordAsync();
          recorder.record();
          timer = setInterval(() => {
            const level = recorder.getStatus().metering;
            if (typeof level === 'number' && Number.isFinite(level)) {
              frames.push(level);
              latest = level;
            }
          }, FRAME_MS);
        } catch (e) {
          console.warn('[Recorder] Audio recorder start error:', e);
        }

        // 3. Register native continuous speech listeners
        try {
          resultSub = ExpoSpeechRecognitionModule.addListener(
            'result',
            (event: ExpoSpeechRecognitionResultEvent) => {
              if (event.results && event.results.length > 0) {
                const text = event.results[0]?.transcript;
                if (text && text.trim()) {
                  heard.push(text.trim());
                }
              }
            }
          );

          errorSub = ExpoSpeechRecognitionModule.addListener('error', (event) => {
            // Auto-restart on transient pauses for continuous 24/7 protection
            if (listening && event.error !== 'not-allowed') {
              setTimeout(() => {
                if (listening) startSpeechEngine();
              }, 400);
            }
          });

          endSub = ExpoSpeechRecognitionModule.addListener('end', () => {
            // Restart recognizer if system ends the session while protection is active
            if (listening) {
              setTimeout(() => {
                if (listening) startSpeechEngine();
              }, 200);
            }
          });

          await startSpeechEngine();
        } catch (e) {
          console.warn('[SpeechRec] Listener setup error:', e);
        }
      },

      async read() {
        const amplitudeDb = frames;
        const transcript = heard.join(' ').trim();
        frames = [];
        heard = [];

        return transcript
          ? { amplitudeDb, frameMs: FRAME_MS, transcript }
          : { amplitudeDb, frameMs: FRAME_MS };
      },

      level() {
        return listening ? latest : null;
      },

      async stop() {
        listening = false;
        latest = null;
        if (timer) clearInterval(timer);
        timer = null;

        try {
          resultSub?.remove?.();
          errorSub?.remove?.();
          endSub?.remove?.();
        } catch {}
        resultSub = null;
        errorSub = null;
        endSub = null;

        try {
          ExpoSpeechRecognitionModule.stop();
        } catch {}

        if (recorder.isRecording) {
          await recorder.stop().catch(() => {});
        }
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      },
    };
  }, [recorder]);
}
