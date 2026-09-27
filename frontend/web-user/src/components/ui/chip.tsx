'use client';

import type { ReactNode } from 'react';
import { Chip as HeroChip } from '@heroui/react';
import { cx } from './cx';

/**
 * neutral  default meta
 * accent   reassurance (armed, delivered, confirmed)
 * route    navigation / location
 * sand     caution (sample data, pending, failed delivery). Always pair with an icon + words.
 * ink      critical: solid ink, never a hue
 * outline  quiet label (Test)
 */
export type ChipTone = 'neutral' | 'accent' | 'route' | 'sand' | 'ink' | 'outline';

const TONES: Record<ChipTone, string> = {
  neutral: 'bg-surface-muted text-ink-2',
  accent: 'bg-accent-soft text-accent',
  route: 'bg-route-soft text-route',
  sand: 'border border-caution-line bg-caution-soft text-invalid',
  ink: 'bg-ink text-canvas',
  outline: 'border border-hairline-strong bg-transparent text-ink-2',
};

export interface ChipProps {
  tone?: ChipTone;
  /** Leading icon or status dot. */
  icon?: ReactNode;
  mono?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}

export function Chip({ tone = 'neutral', icon, mono, title, className, children }: ChipProps) {
  return (
    <HeroChip
      size="sm"
      radius="full"
      variant="flat"
      title={title}
      startContent={icon}
      classNames={{
        base: cx('h-6 gap-1 px-2 text-small [&_svg]:size-3.5', TONES[tone], className),
        content: cx('px-0 font-medium', mono && 'font-mono'),
      }}
    >
      {children}
    </HeroChip>
  );
}
