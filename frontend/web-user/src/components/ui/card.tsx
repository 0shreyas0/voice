'use client';

import type { ReactNode } from 'react';
import { Card as HeroCard, type CardProps as HeroCardProps } from '@heroui/react';
import { cx } from './cx';
import { Eyebrow, Heading } from './text';

/** Elevated surface: 16px radius, hairline border, no shadow. */
export function Card({ className, children, ...props }: HeroCardProps) {
  return (
    <HeroCard shadow="none" radius="lg" className={cx('border border-hairline bg-surface text-ink', className)} {...props}>
      {children}
    </HeroCard>
  );
}

interface CardHeaderProps {
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Right-aligned slot (chips, links). */
  actions?: ReactNode;
  /** Id for the heading, so the card can be `aria-labelledby` it. */
  titleId?: string;
  className?: string;
}

export function CardHeader({ title, eyebrow, description, actions, titleId, className }: CardHeaderProps) {
  return (
    <div className={cx('flex items-start justify-between gap-4 px-4 pt-4 sm:px-6 sm:pt-6', className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
        <Heading level="h2" id={titleId}>
          {title}
        </Heading>
        {description && <p className="text-small text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('px-4 py-4 sm:px-6 sm:py-6', className)}>{children}</div>;
}
