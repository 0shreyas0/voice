// Native (iOS/Android) microphone & speech recognition source via expo-speech-recognition + expo-audio.
// Continuously transcribes speech and meters sound levels for real-time distress detection. Speech is
// recognised on-device whenever the phone can (canRecognizeOnDevice); otherwise the platform's network
// recognizer is used so the code word still works. expo-speech-recognition needs a development build:
// Expo Go doesn't ship it, so there only the sound levels run.
import { useMemo } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ExpoSpeechRecognitionModule, ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import type { AudioSource } from '../detection/loop';

const FRAME_MS = 100;
const LANG = 'en-US';

type SpeechModule = typeof ExpoSpeechRecognitionModule;
// Looked up directly: importing ExpoSpeechRecognitionModule throws where the native module is missing (Expo Go).
const Speech = requireOptionalNativeModule<SpeechModule>('ExpoSpeechRecognition');

export const micTranscriptSupported = Speech !== null;

let offlineModelRequested = false;
let networkFallbackLogged = false;

function warnNetworkFallback(reason: string) {
  if (networkFallbackLogged) return;
  networkFallbackLogged = true;
  console.warn(`[SpeechRec] ${reason}; using the network recognizer so the code word still works.`);
}

/**
 * iOS: on-device whenever the recognizer supports it (if the en-US recognizer itself can't, the library quietly
 * uses the network). Android: only once the en-US on-device model is installed, because the on-device
 * recognizer fails without it; if it's missing, asks Android to download it (once per app run) for next time.
 */
async function canRecognizeOnDevice(speech: SpeechModule): Promise<boolean> {
  try {
    if (!speech.supportsOnDeviceRecognition()) return false;
    if (Platform.OS !== 'android') return true;
    // Capped so a recognition service that never answers can't hold up start().
    const locales = await Promise.race([
      speech.getSupportedLocales({}),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    if (!locales) return false;
    if (locales.installedLocales.some((l) => l.toLowerCase() === LANG.toLowerCase())) return true;
    if (!offlineModelRequested) {
      offlineModelRequested = true;
      speech
        .androidTriggerOfflineModelDownload({ locale: LANG })
        .then((r) => console.log(`[SpeechRec] On-device ${LANG} model: ${r.status}`))
        .catch((e) => console.warn(`[SpeechRec] Could not request the on-device ${LANG} model:`, e));
    }
  } catch (e) {
    console.warn('[SpeechRec] On-device check failed:', e);
  }
  return false;
}

export function useMicSource(): AudioSource {
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });

  return useMemo<AudioSource>(() => {
    let frames: number[] = [];
    let heard: string[] = [];
    let latest: number | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let listening = false;
    let onDevice = false;
    let resultSub: { remove: () => void } | null = null;
    let errorSub: { remove: () => void } | null = null;
    let endSub: { remove: () => void } | null = null;

    const startSpeechEngine = async () => {
      if (!Speech) return;
      try {
        const state = await Speech.getStateAsync?.().catch(() => 'inactive');
        if (state === 'recognizing') return;

        Speech.start({
          lang: LANG,
          interimResults: true,
          continuous: true,
          requiresOnDeviceRecognition: onDevice,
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
          await Speech?.requestPermissionsAsync?.();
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

        if (!Speech) {
          console.warn('[SpeechRec] Speech recognition is not in this build (Expo Go); sound levels only.');
          return;
        }

        // 3. Register native continuous speech listeners
        try {
          onDevice = await canRecognizeOnDevice(Speech);
          if (!listening) return; // stopped while checking
          if (!onDevice) warnNetworkFallback('On-device speech recognition is unavailable on this phone');

          resultSub = Speech.addListener(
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

          errorSub = Speech.addListener('error', (event) => {
            // The on-device recognizer is missing its language model or assets: switch to the network one.
            if (onDevice && (event.error === 'language-not-supported' || event.error === 'service-not-allowed')) {
              onDevice = false;
              warnNetworkFallback(`On-device speech recognition failed (${event.error})`);
            }
            // Auto-restart on transient pauses for continuous 24/7 protection
            if (listening && event.error !== 'not-allowed') {
              setTimeout(() => {
                if (listening) startSpeechEngine();
              }, 400);
            }
          });

          endSub = Speech.addListener('end', () => {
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
          Speech?.stop();
        } catch {}

        if (recorder.isRecording) {
          await recorder.stop().catch(() => {});
        }
        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      },
    };
  }, [recorder]);
}
