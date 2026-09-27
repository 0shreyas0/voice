import type { ReactNode } from 'react';
import { Card, CardBody, CardHeader, cn } from '@heroui/react';
import { Eyebrow } from './Text';

interface PanelProps {
  title?: ReactNode;
  /** Required with `title`: the heading id the section is labelled by. */
  titleId?: string;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  /** Body without padding, for tables and charts that run edge to edge. */
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  'aria-label'?: string;
  children: ReactNode;
}

/** Small elevated surface without a header (stat tiles). */
export function Tile({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Card shadow="none" radius="lg" classNames={{ base: cn('border border-hairline bg-surface p-4 text-ink', className) }}>
      {children}
    </Card>
  );
}

/** Elevated surface (12px radius, hairline border). Inner elements use 8px radii. */
export function Panel({ title, titleId, eyebrow, actions, flush = false, className, bodyClassName, children, ...rest }: PanelProps) {
  return (
    <Card
      as="section"
      shadow="none"
      radius="lg"
      aria-labelledby={title ? titleId : undefined}
      aria-label={rest['aria-label']}
      classNames={{ base: cn('overflow-visible border border-hairline bg-surface text-ink', className) }}
    >
      {(title || eyebrow || actions) && (
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-0">
          <div className="min-w-0">
            {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
            {title && (
              <h2 id={titleId} className="text-lg text-ink">
                {title}
              </h2>
            )}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </CardHeader>
      )}
      <CardBody className={cn('overflow-visible', flush ? 'p-0' : 'p-4', bodyClassName)}>{children}</CardBody>
    </Card>
  );
}
