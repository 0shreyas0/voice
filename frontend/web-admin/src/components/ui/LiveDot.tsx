import { cn } from '@heroui/react';

/** 6px emerald dot with a slow halo pulse (2s; stilled by prefers-reduced-motion). */
export function LiveDot({ active = true, className }: { active?: boolean; className?: string }) {
  return (
    <span className={cn('relative inline-flex size-1.5 shrink-0', className)} aria-hidden>
      {active && <span className="absolute inset-0 rounded-full bg-live animate-live" />}
      <span className={cn('relative inline-flex size-1.5 rounded-full', active ? 'bg-live' : 'bg-ink-3')} />
    </span>
  );
}
