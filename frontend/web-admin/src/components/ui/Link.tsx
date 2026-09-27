import type { MouseEvent, PointerEvent, ReactNode } from 'react';
import NextLink from 'next/link';
import { cn } from '@heroui/react';
import { ExternalLink as ExternalIcon } from 'lucide-react';

// Links inside an interactive table row must not also trigger the row's action.
const stop = (e: MouseEvent | PointerEvent) => e.stopPropagation();

interface LinkProps {
  href: string;
  className?: string;
  title?: string;
  /** Stop pointer/click propagation (links nested in clickable rows). */
  isolate?: boolean;
  children: ReactNode;
}

export function TextLink({ href, className, title, isolate = false, children }: LinkProps) {
  return (
    <NextLink
      href={href}
      title={title}
      className={cn('text-route underline-offset-4 hover:underline', className)}
      onPointerDown={isolate ? stop : undefined}
      onClick={isolate ? stop : undefined}
    >
      {children}
    </NextLink>
  );
}

/** Opens in a new tab; says so to screen readers. */
export function ExternalLink({ href, className, title, isolate = false, children }: LinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className={cn('inline-flex items-center gap-1 text-route underline-offset-4 hover:underline', className)}
      onPointerDown={isolate ? stop : undefined}
      onClick={isolate ? stop : undefined}
    >
      {children}
      <ExternalIcon size={14} strokeWidth={2} aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
