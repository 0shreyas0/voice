// Theme colours for the few consumers that need a JS value (SVG icons, the map page, animated styles).
// Values come from global.css through Uniwind, so light/dark stay in one place.
import { useMemo } from 'react';
import { useCSSVariable } from 'uniwind';

const TONES = [
  'canvas',
  'surface',
  'surface-muted',
  'ink',
  'ink-2',
  'ink-3',
  'hairline',
  'hairline-strong',
  'accent',
  'accent-ink',
  'accent-soft',
  'route',
  'invalid',
  'anchor',
  'anchor-ink',
  'live',
] as const;

export type Tone = (typeof TONES)[number];
export type Tokens = Record<Tone, string>;

const VARIABLES = TONES.map((t) => `--color-${t}`);

export function useTokens(): Tokens {
  const values = useCSSVariable(VARIABLES);
  const key = values.join('|');
  return useMemo(() => {
    const out = {} as Tokens;
    TONES.forEach((t, i) => {
      const v = values[i];
      out[t] = typeof v === 'string' ? v.trim() : '';
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
