// Single-choice row of 48px segments (roles, sensitivity, audio source).
import { Pressable, View } from 'react-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';
import { Text } from './Text';

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled,
  className,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <View className={cn('flex-row flex-wrap gap-2', className)} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled }}
            disabled={disabled}
            onPress={() => {
              tapHaptic();
              onChange(o.value);
            }}
            className={cn(
              'min-h-12 justify-center rounded-lg border px-4 active:opacity-70 disabled:opacity-50',
              on ? 'border-accent bg-accent-soft' : 'border-hairline-strong bg-surface',
            )}
          >
            <Text variant="label" tone={on ? 'accent' : 'ink-2'}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
