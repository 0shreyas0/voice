// Mock audio source: replays a JSON fixture (metering envelope + timed transcript) in fixed chunks.
import type { AudioChunk, AudioSource } from './loop';

export interface AudioFixture {
  name: string;
  description: string;
  frame_ms: number;
  amplitude_db: number[];
  /** `{codeword}` / `{cancelword}` placeholders are replaced with the user's phrases at replay time. */
  transcripts: { at_ms: number; text: string }[];
}

export interface Phrases {
  codeword: string;
  cancelword: string;
}

/** Defaults used by the mock fixtures; they pass the backend collision check as a pair. */
export const DEFAULT_MOCK_PHRASES: Phrases = { codeword: 'blue pineapple', cancelword: 'sunny garden' };

export function createFixtureSource(
  fixture: AudioFixture,
  opts: { chunkMs?: number; phrases?: Phrases } = {},
): AudioSource {
  const frameMs = fixture.frame_ms;
  const perChunk = Math.max(1, Math.round((opts.chunkMs ?? 2000) / frameMs));
  const phrases = opts.phrases ?? DEFAULT_MOCK_PHRASES;
  let pos = 0;
  // For UI metering: the last chunk handed out, played back against the wall clock.
  let lastChunk: number[] = [];
  let lastReadAt = 0;

  const fill = (text: string) =>
    text.replace(/\{codeword\}/g, phrases.codeword).replace(/\{cancelword\}/g, phrases.cancelword);

  return {
    async start() {
      pos = 0;
      lastChunk = [];
    },
    async read(): Promise<AudioChunk | null> {
      if (pos >= fixture.amplitude_db.length) return null;
      const startMs = pos * frameMs;
      const amplitudeDb = fixture.amplitude_db.slice(pos, pos + perChunk);
      pos += perChunk;
      lastChunk = amplitudeDb;
      lastReadAt = Date.now();
      const endMs = pos * frameMs;
      const transcript = fixture.transcripts
        .filter((t) => t.at_ms >= startMs && t.at_ms < endMs)
        .map((t) => fill(t.text))
        .join(' ');
      return transcript ? { amplitudeDb, frameMs, transcript } : { amplitudeDb, frameMs };
    },
    level() {
      if (!lastChunk.length) return null;
      const i = Math.min(lastChunk.length - 1, Math.floor((Date.now() - lastReadAt) / frameMs));
      return lastChunk[i];
    },
    async stop() {
      lastChunk = [];
    },
  };
}
