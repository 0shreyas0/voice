// Native (iOS/Android) microphone source: expo-audio recording with metering, polled every 100 ms.
// Speech-to-text is not available in Expo Go, so no transcript is produced here.
// Web uses useMicSource.web.ts instead (Metro picks the platform file).
import { useMemo } from 'react';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import type { AudioSource } from '../detection/loop';

const FRAME_MS = 100;

export const micTranscriptSupported = false;

export function useMicSource(): AudioSource {
  const recorder = useAudioRecorder({ ...RecordingPresets.LOW_QUALITY, isMeteringEnabled: true });

  return useMemo<AudioSource>(() => {
    let frames: number[] = [];
    let timer: ReturnType<typeof setInterval> | null = null;

    return {
      async start() {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error('Microphone permission was not granted.');
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        frames = [];
        timer = setInterval(() => {
          const level = recorder.getStatus().metering;
          if (typeof level === 'number' && Number.isFinite(level)) frames.push(level);
        }, FRAME_MS);
      },
      async read() {
        const amplitudeDb = frames;
        frames = [];
        return { amplitudeDb, frameMs: FRAME_MS };
      },
      async stop() {
        if (timer) clearInterval(timer);
        timer = null;
        if (recorder.isRecording) await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false });
      },
    };
  }, [recorder]);
}
