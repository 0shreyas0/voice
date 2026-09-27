// 48×48 icon-only control.
import type { LucideIcon } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';
import { Icon } from './Icon';
import type { Tone } from './tokens';

export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  tone = 'ink-2',
  className,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: Tone;
  className?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      className={cn(
        'h-12 w-12 items-center justify-center rounded-xl border border-hairline bg-surface active:bg-surface-muted disabled:opacity-40',
        className,
      )}
    >
      <Icon as={icon} tone={tone} />
    </Pressable>
  );
}
