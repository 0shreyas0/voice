'use client';

import NextLink from 'next/link';
import { Button as HeroButton, type ButtonProps as HeroButtonProps } from '@heroui/react';
import { cx } from './cx';

/**
 * primary   teal, the reassuring main action on a screen
 * anchor    slate with a 1px top highlight, the single strongest tactile action (also "critical" confirms)
 * secondary surface + strong hairline
 * ghost     quiet, for row actions
 * route     cobalt text, navigation-like actions ("Show message", "View as table")
 */
export type ButtonTone = 'primary' | 'anchor' | 'secondary' | 'ghost' | 'route';

const HERO: Record<ButtonTone, Pick<HeroButtonProps, 'color' | 'variant'>> = {
  primary: { color: 'primary', variant: 'solid' },
  anchor: { color: 'default', variant: 'solid' },
  secondary: { color: 'default', variant: 'bordered' },
  ghost: { color: 'default', variant: 'light' },
  route: { color: 'secondary', variant: 'light' },
};

const TONE_CLASS: Record<ButtonTone, string> = {
  primary: 'font-medium',
  anchor: 'bg-anchor text-anchor-ink shadow-anchor font-medium data-[pressed=true]:bg-anchor-pressed',
  secondary: 'border-hairline-strong bg-surface text-ink font-medium data-[hover=true]:bg-surface-muted',
  ghost: 'text-ink-2 data-[hover=true]:bg-surface-muted data-[hover=true]:text-ink',
  route: 'text-route font-medium data-[hover=true]:bg-route-soft',
};

const BASE = 'text-medium duration-200 ease-calm';

export interface ButtonProps extends Omit<HeroButtonProps, 'color' | 'variant'> {
  tone?: ButtonTone;
}

export function Button({ tone = 'secondary', className, size = 'md', ...props }: ButtonProps) {
  return <HeroButton {...HERO[tone]} size={size} className={cx(BASE, TONE_CLASS[tone], className)} {...props} />;
}

export interface LinkButtonProps extends Omit<ButtonProps, 'href' | 'onPress' | 'type'> {
  href: string;
}

/** A Next.js link that looks like a button. */
export function LinkButton({ tone = 'secondary', className, size = 'md', href, ...props }: LinkButtonProps) {
  return (
    <HeroButton
      as={NextLink}
      href={href}
      {...HERO[tone]}
      size={size}
      className={cx(BASE, TONE_CLASS[tone], className)}
      {...props}
    />
  );
}
