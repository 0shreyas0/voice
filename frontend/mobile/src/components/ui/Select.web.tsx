// Web fallback for Select (same props as Select.tsx). HeroUI Native's popover waits for onLayout to report
// the content's final y, but react-native-web's onLayout is ResizeObserver-based and never fires for a
// position-only change, so the popover stays at opacity 0 in the browser. Here the list opens inline,
// directly beneath the trigger.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';
import { Icon } from './Icon';
import { Check, ChevronDown } from './icons';
import type { SelectItem } from './Select';
import { Text } from './Text';

export type { SelectItem } from './Select';

export function Select({
  items,
  value,
  onChange,
  placeholder,
  disabled,
  className,
}: {
  items: SelectItem[];
  value: string | null;
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = items.find((i) => i.value === value);
  return (
    <View className="gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => {
          tapHaptic();
          setOpen(!open);
        }}
        className={cn(
          'min-h-12 flex-row items-center gap-3 rounded-lg border border-hairline-strong bg-surface px-3 py-2 active:bg-surface-muted disabled:opacity-50',
          className,
        )}
      >
        {selected?.icon}
        <Text variant="body" tone={selected ? 'ink' : 'ink-3'} className="flex-1" numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        {selected?.meta ? <Text variant="mono">{selected.meta}</Text> : null}
        <View className={open ? 'rotate-180' : undefined}>
          <Icon as={ChevronDown} tone="ink-3" size={16} />
        </View>
      </Pressable>
      {open ? (
        <View className="rounded-xl border border-hairline bg-surface p-1" accessibilityRole="list">
          {items.map((item) => {
            const on = item.value === value;
            return (
              <Pressable
                key={item.value}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tapHaptic();
                  onChange(item.value);
                  setOpen(false);
                }}
                className="min-h-12 flex-row items-center gap-3 rounded-lg px-2 py-2 active:bg-surface-muted"
              >
                {item.icon}
                <View className="flex-1 gap-0.5">
                  <Text variant="label" className="text-base">
                    {item.label}
                  </Text>
                  {item.description ? <Text variant="small">{item.description}</Text> : null}
                </View>
                {item.meta ? <Text variant="mono">{item.meta}</Text> : null}
                <View className="w-5 items-center">{on ? <Icon as={Check} tone="accent" size={16} /> : null}</View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
