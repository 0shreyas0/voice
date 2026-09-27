'use client';

import type { ReactNode } from 'react';
import NextLink from 'next/link';
import { Link as HeroLink } from '@heroui/react';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { cx } from './cx';

/** Cobalt text link. `external` opens a new tab and says so to screen readers. */
export function TextLink({
  href,
  external,
  className,
  children,
}: {
  href: string;
  external?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const classes = cx('gap-1 text-medium font-medium text-route underline-offset-4 hover:underline', className);
  if (external) {
    return (
      <HeroLink href={href} isExternal className={classes}>
        {children}
        <ArrowUpRight aria-hidden="true" className="size-3.5" />
        <span className="sr-only"> (opens in a new tab)</span>
      </HeroLink>
    );
  }
  return (
    <HeroLink as={NextLink} href={href} className={classes}>
      {children}
    </HeroLink>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <HeroLink
      as={NextLink}
      href={href}
      className="-ms-2 h-10 gap-2 rounded-medium px-2 text-small font-medium text-ink-2 hover:text-ink"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {children}
    </HeroLink>
  );
}
