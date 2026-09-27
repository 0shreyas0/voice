// Type scale. Every variant sets an explicit DM Sans / DM Mono family (one family per weight, never a
// fontWeight), so neither Android nor the browser can fall back to Roboto / system fonts.
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { tv, type VariantProps } from 'tailwind-variants';

const text = tv({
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
      /** Coordinates, times, distances, percentages. */
      mono: 'font-mono text-sm text-ink-2',
      monoStrong: 'font-mono-medium text-sm text-ink',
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

export type TextProps = RNTextProps & VariantProps<typeof text> & { className?: string };

export function Text({ variant, tone, className, ...props }: TextProps) {
  return <RNText className={text({ variant, tone, className })} {...props} />;
}
