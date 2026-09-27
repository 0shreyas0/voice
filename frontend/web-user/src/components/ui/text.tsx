import type { ElementType, ReactNode } from 'react';
import { cx } from './cx';

type HeadingLevel = 'display' | 'h1' | 'h2' | 'h3';

const HEADING_CLASS: Record<HeadingLevel, string> = {
  display: 'text-display text-ink',
  h1: 'text-h1 text-ink',
  h2: 'text-h2 text-ink',
  h3: 'text-h3 text-ink',
};

const HEADING_TAG: Record<HeadingLevel, ElementType> = { display: 'h1', h1: 'h1', h2: 'h2', h3: 'h3' };

/** Headings: weight 600, tracking -0.02em (set by the text-* scale). */
export function Heading({
  level,
  as,
  id,
  className,
  children,
}: {
  level: HeadingLevel;
  as?: ElementType;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const Tag = as ?? HEADING_TAG[level];
  return (
    <Tag id={id} className={cx(HEADING_CLASS[level], className)}>
      {children}
    </Tag>
  );
}

/** 11/16 uppercase, +0.05em, ink-3, weight 500. */
export function Eyebrow({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <span id={id} className={cx('block text-tiny font-medium uppercase tracking-eyebrow text-ink-3', className)}>
      {children}
    </span>
  );
}

/** DM Mono for coordinates, timestamps, IDs, percentages and counts. `tabular` only where numbers align in columns. */
export function Mono({
  tabular,
  className,
  children,
  title,
}: {
  tabular?: boolean;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span title={title} className={cx('font-mono', tabular && 'tabular-nums', className)}>
      {children}
    </span>
  );
}

/** Screen-reader-only text. */
export function VisuallyHidden({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>;
}
