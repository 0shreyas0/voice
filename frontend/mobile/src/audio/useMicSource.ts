// Native (iOS/Android) microphone & speech recognition source via expo-speech-recognition + expo-audio.
// Continuously transcribes speech and meters sound levels for real-time distress detection. Speech is
// recognised on-device whenever the phone can (canRecognizeOnDevice); otherwise the platform's network
// recognizer is used so the code word still works. expo-speech-recognition needs a development build:
// Expo Go doesn't ship it, so there only the sound levels run.
import { useMemo } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { ExpoSpeechRecognitionModule, ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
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
  return useMemo<AudioSource>(() => {
    let frames: number[] = [];
    let heard: string[] = [];
    let latest: number | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let listening = false;
    let onDevice = false;
    let resultSub: { remove: () => void } | null = null;
    let errorSub: { remove: () => void } | null = null;
    let endSub: { remove: () => void } | null = null;
    let volumeSub: { remove: () => void } | null = null;

    const startSpeechEngine = async () => {
      if (!Speech || !listening) return;
      try {
        const state = await Speech.getStateAsync?.().catch(() => 'inactive');
        if (state === 'recognizing') return;

        await Speech.start({
          lang: LANG,
          interimResults: true,
          continuous: true,
          requiresOnDeviceRecognition: onDevice,
          addsPunctuation: false,
        });
      } catch (err) {
        console.warn('[SpeechRec] Native recognizer start error:', err);
        // Retry shortly if it was temporarily busy or reallocating mic
        if (listening) {
          if (restartTimer) clearTimeout(restartTimer);
          restartTimer = setTimeout(() => {
            if (listening) startSpeechEngine();
          }, 500);
        }
      }
    };

    return {
      async start() {
        listening = true;
        frames = [];
        heard = [];
        latest = null;

        // 1. Request native speech recognition and microphone permissions
        try {
          await Speech?.requestPermissionsAsync?.().catch(() => {});
        } catch (e) {
          console.warn('[SpeechRec] Permission request error:', e);
        }

        try {
          const micPerm = await requestRecordingPermissionsAsync().catch(() => ({ granted: false }));
          if (!micPerm.granted) {
            console.warn('[SpeechRec] Microphone permission was not granted by user.');
          }
        } catch (e) {
          console.warn('[SpeechRec] Mic permission error:', e);
        }

        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }).catch(() => {});

        if (Speech) {
          // 2. Hardware Speech Recognizer with native volumechange & continuous restart loop
          try {
            onDevice = await canRecognizeOnDevice(Speech);
            if (!listening) return;

            // Volume/amplitude metering directly from the hardware mic stream (triggers Android green dot)
            volumeSub = Speech.addListener('volumechange', (event: { value: number }) => {
              if (typeof event?.value === 'number') {
                // event.value is typically between -2 and 10 dB
                const normalizedDb = Math.max(-100, Math.min(0, (event.value - 2) * 8 - 40));
                frames.push(normalizedDb);
                // The detection thresholds are tuned to normalizedDb, but its 8 dB per unit is too coarse
                // to draw with: ordinary speech lands at the top of the range and the wave flat-tops. The
                // UI level spreads the same reading over the wave's -62..-18 dBFS range instead.
                latest = Math.max(-70, Math.min(-5, event.value * 5 - 55));
              }
            });

            resultSub = Speech.addListener(
              'result',
              (event: ExpoSpeechRecognitionResultEvent) => {
                if (event.results && event.results.length > 0) {
                  for (const res of event.results) {
                    if (res?.transcript && res.transcript.trim()) {
                      heard.push(res.transcript.trim());
                    }
                  }
                }
              }
            );

            errorSub = Speech.addListener('error', (event) => {
              if (onDevice && (event.error === 'language-not-supported' || event.error === 'service-not-allowed')) {
                onDevice = false;
                warnNetworkFallback(`On-device speech recognition failed (${event.error})`);
              }
              // Auto-restart on transient pauses / timeouts to keep mic open 24/7
              if (listening && event.error !== 'not-allowed') {
                if (restartTimer) clearTimeout(restartTimer);
                restartTimer = setTimeout(() => {
                  if (listening) startSpeechEngine();
                }, 300);
              }
            });

            endSub = Speech.addListener('end', () => {
              // Seamlessly restart when utterance finishes
              if (listening) {
                if (restartTimer) clearTimeout(restartTimer);
                restartTimer = setTimeout(() => {
                  if (listening) startSpeechEngine();
                }, 150);
              }
            });

            await startSpeechEngine();
          } catch (e) {
            console.warn('[SpeechRec] Listener setup error:', e);
          }
        }
      },

      async read() {
        const amplitudeDb = [...frames];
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
        if (restartTimer) clearTimeout(restartTimer);
        restartTimer = null;

        try {
          resultSub?.remove?.();
          errorSub?.remove?.();
          endSub?.remove?.();
          volumeSub?.remove?.();
        } catch {}
        resultSub = null;
        errorSub = null;
        endSub = null;
        volumeSub = null;

        try {
          Speech?.stop();
        } catch {}

        await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      },
    };
  }, []);
}
