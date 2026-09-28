import { tv, type VariantProps } from 'tailwind-variants';

export const text = tv({
  base: 'font-sans text-base text-ink',
  variants: {
    variant: {
      display: 'font-sans-semibold text-4xl tracking-[-0.64px] text-ink',
      h1: 'font-sans-semibold text-2xl tracking-[-0.48px] text-ink',
      h2: 'font-sans-semibold text-lg tracking-[-0.36px] text-ink',
      h3: 'font-sans-semibold text-base tracking-[-0.3px] text-ink',
      body: 'font-sans text-base text-ink-2',
      small: 'font-sans text-sm text-ink-2',
      label: 'font-sans-medium text-sm text-ink',
      eyebrow: 'font-sans-medium text-xs uppercase tracking-[0.55px] text-ink-3',
      /** Inline numbers / coordinates. Uses sans-medium to blend with body copy. */
      mono: 'font-sans-medium text-sm text-ink-2',
      monoStrong: 'font-sans-semibold text-sm text-ink',
      /** Bebas Neue — Instamart-style bold numerics (countdowns, scores, elapsed times). */
      timer: 'font-timer text-3xl tracking-wide text-ink leading-none',
      /** Larger variant for the hero walk-session timer. */
      timerLg: 'font-timer text-5xl tracking-wide text-ink leading-none',
    },
    tone: {
      ink: 'text-ink',
      'ink-2': 'text-ink-2',
      'ink-3': 'text-ink-3',
      accent: 'text-accent',
      route: 'text-route',
      invalid: 'text-invalid',
      'anchor-ink': 'text-anchor-ink',
      'accent-ink': 'text-accent-ink',
    },
  },
  defaultVariants: { variant: 'body' },
});

export type TextVariants = VariantProps<typeof text>;
