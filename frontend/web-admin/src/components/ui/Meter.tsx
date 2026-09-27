import { cn } from '@heroui/react';

interface MeterProps {
  /** 0..1 */
  value: number;
  /** Optional 0..1 marker (e.g. a threshold), drawn as a 2px ink tick. */
  marker?: number;
  className?: string;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Horizontal meter. Fill and track come from one hue (cobalt fill on a cobalt-soft track), so the
 * scale reads across the whole bar. Decorative: always render the value as text next to it.
 */
export function Meter({ value, marker, className }: MeterProps) {
  return (
    <div className={cn('relative h-2 w-full rounded-full bg-route-soft', className)} aria-hidden>
      <div
        className="h-full rounded-full bg-route transition-[width] duration-200 ease-snap"
        style={{ width: `${clamp(value) * 100}%` }}
      />
      {marker !== undefined && (
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink" style={{ left: `calc(${clamp(marker) * 100}% - 1px)` }} />
      )}
    </div>
  );
}
