import type { ReactNode } from 'react';
import { Chip as HeroChip, cn } from '@heroui/react';

export type ChipTone = 'outline' | 'muted' | 'sand' | 'route' | 'route-soft' | 'accent-soft' | 'ink';

// No panic hues: caution is sand, the strongest state is solid ink (inverts in dark mode).
const TONES: Record<ChipTone, string> = {
  outline: 'border-hairline-strong bg-transparent text-ink-2',
  muted: 'border-hairline bg-surface-muted text-ink-2',
  sand: 'border-sand-200 bg-sand-100 text-sand-800 dark:border-sand-800 dark:bg-sand-900 dark:text-sand-200',
  route: 'border-transparent bg-route text-on-route',
  'route-soft': 'border-transparent bg-route-soft text-route',
  'accent-soft': 'border-transparent bg-accent-soft text-accent',
  ink: 'border-transparent bg-ink text-canvas',
};

interface ChipProps {
  tone?: ChipTone;
  /** A 14px stroked icon (lucide), always paired with the text. */
  icon?: ReactNode;
  className?: string;
  title?: string;
  children: ReactNode;
}

export function Chip({ tone = 'outline', icon, className, title, children }: ChipProps) {
  return (
    <HeroChip
      variant="flat"
      size="sm"
      radius="sm"
      title={title}
      startContent={icon}
      classNames={{
        base: cn('h-6 max-w-none gap-1 border px-2', TONES[tone], className),
        content: 'px-0 text-sm font-medium whitespace-nowrap',
      }}
    >
      {children}
    </HeroChip>
  );
}
