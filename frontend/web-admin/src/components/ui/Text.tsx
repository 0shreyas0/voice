import type { ReactNode } from 'react';
import { cn } from '@heroui/react';

interface TextProps {
  children: ReactNode;
  className?: string;
  id?: string;
}

/** 11/16 uppercase label (ink-3). Decorative context only: ink-3 is below 4.5:1 on light surfaces. */
export function Eyebrow({ children, className, id }: TextProps) {
  return (
    <p id={id} className={cn('text-2xs uppercase text-ink-3', className)}>
      {children}
    </p>
  );
}

/** DM Mono for coordinates, timestamps, IDs, percentages and counts. */
export function Mono({ children, className, title }: TextProps & { title?: string }) {
  return (
    <span className={cn('font-mono tabular-nums', className)} title={title}>
      {children}
    </span>
  );
}

export function Caption({ children, className, id }: TextProps) {
  return (
    <p id={id} className={cn('text-sm text-ink-2', className)}>
      {children}
    </p>
  );
}

interface PageHeaderProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned controls or status. */
  aside?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, aside }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <Eyebrow className="mb-1">{eyebrow}</Eyebrow>}
        <h1 className="text-2xl text-ink">{title}</h1>
        {description && <p className="mt-1 text-base text-ink-2">{description}</p>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-3">{aside}</div>}
    </header>
  );
}
