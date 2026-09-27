// HeroUI Native Chip, recoloured to the calm palette. Non-interactive (status / labels).
import type { ReactNode } from 'react';
import { Chip as HeroChip } from 'heroui-native';
import { cn } from './cn';

export type ChipTone = 'neutral' | 'accent' | 'route' | 'sand';

const ROOT: Record<ChipTone, string> = {
  neutral: 'bg-surface-muted! border border-hairline',
  accent: 'bg-accent-soft!',
  route: 'bg-surface-muted!',
  sand: 'bg-sand-100! dark:bg-sand-700/40!',
};

const LABEL: Record<ChipTone, string> = {
  neutral: 'text-ink-2!',
  accent: 'text-accent!',
  route: 'text-route!',
  sand: 'text-sand-700! dark:text-sand-300!',
};

export function Chip({
  label,
  tone = 'neutral',
  icon,
  className,
}: {
  label: string;
  tone?: ChipTone;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <HeroChip size="sm" variant="soft" color="default" className={cn('gap-1.5', ROOT[tone], className)}>
      {icon}
      <HeroChip.Label className={cn('font-sans-medium', LABEL[tone])}>{label}</HeroChip.Label>
    </HeroChip>
  );
}
