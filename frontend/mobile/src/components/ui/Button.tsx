// HeroUI Native Button with the SilentSignal variants. 48px minimum height, light haptic on every press.
// HeroUI's component CSS is unlayered, so the few properties we re-skin use Tailwind's `!` modifier.
import type { ReactNode } from 'react';
import { Button as HeroButton, Spinner } from 'heroui-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';
import { useTokens } from './tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'link';

export type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
  /** Inside a Card the button hugs an 8px inset, so its radius drops to 8. */
  nested?: boolean;
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
  className?: string;
  accessibilityLabel?: string;
};

const HERO_VARIANT = { primary: 'primary', secondary: 'outline', ghost: 'ghost', link: 'ghost' } as const;

const ROOT: Record<ButtonVariant, string> = {
  primary: '',
  secondary: 'border-hairline-strong! bg-surface!',
  ghost: '',
  link: 'self-start px-1!',
};

const LABEL: Record<ButtonVariant, string> = {
  primary: 'text-accent-ink!',
  secondary: 'text-ink!',
  ghost: 'text-ink!',
  link: 'text-route!',
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  nested,
  disabled,
  busy,
  icon,
  className,
  accessibilityLabel,
}: ButtonProps) {
  const t = useTokens();
  return (
    <HeroButton
      variant={HERO_VARIANT[variant]}
      size={size}
      isDisabled={disabled || busy}
      accessibilityLabel={accessibilityLabel ?? title}
      className={cn(nested ? 'rounded-lg!' : 'rounded-xl!', 'min-h-12', ROOT[variant], className)}
      onPress={() => {
        tapHaptic();
        onPress();
      }}
    >
      {busy ? (
        <Spinner size="sm" color={variant === 'primary' ? t['accent-ink'] : t['ink-2']} />
      ) : (
        <>
          {icon}
          <HeroButton.Label className={cn('font-sans-medium', LABEL[variant])}>{title}</HeroButton.Label>
        </>
      )}
    </HeroButton>
  );
}
