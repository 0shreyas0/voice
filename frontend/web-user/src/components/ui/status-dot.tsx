import { cx } from './cx';

export type DotTone = 'live' | 'off' | 'sand' | 'current';

const TONES: Record<DotTone, string> = {
  live: 'bg-live',
  off: 'bg-transparent ring-1 ring-inset ring-ink-3',
  sand: 'bg-invalid',
  current: 'bg-current',
};

/** 6px status dot. `pulse` is a slow (2.4s) halo, removed under prefers-reduced-motion. */
export function StatusDot({ tone, pulse, className }: { tone: DotTone; pulse?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-block size-1.5 shrink-0 rounded-full',
        TONES[tone],
        pulse && 'animate-live-pulse motion-reduce:animate-none',
        className,
      )}
    />
  );
}
