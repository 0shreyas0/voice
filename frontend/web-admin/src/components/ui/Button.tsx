'use client';

import { Button as HeroButton, cn, type ButtonProps as HeroButtonProps } from '@heroui/react';

/**
 * primary  – teal accent, the main positive action (Acknowledge, Sign in)
 * anchor   – slate, the strongest / irreversible action (confirm in a dialog)
 * secondary – bordered surface button
 * quiet    – text-weight button for low-emphasis actions
 */
export type ButtonTone = 'primary' | 'anchor' | 'secondary' | 'quiet';

const TONES: Record<ButtonTone, string> = {
  primary: 'bg-accent text-on-accent',
  anchor: 'bg-anchor text-anchor-ink shadow-anchor data-[pressed=true]:bg-anchor-pressed',
  secondary: 'bg-surface text-ink border border-hairline-strong data-[hover=true]:bg-surface-muted',
  quiet: 'bg-transparent text-ink-2 data-[hover=true]:bg-surface-muted data-[hover=true]:text-ink',
};

export interface ButtonProps extends Omit<HeroButtonProps, 'color' | 'variant' | 'size' | 'radius'> {
  tone?: ButtonTone;
}

/** Always 40px tall (minimum hit target). */
export function Button({ tone = 'secondary', className, ...props }: ButtonProps) {
  return (
    <HeroButton
      variant="solid"
      size="md"
      radius="md"
      className={cn(
        'h-10 min-w-10 gap-2 px-4 text-base font-medium',
        'transition-[background-color,border-color,color,opacity,transform] duration-200 ease-snap',
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
