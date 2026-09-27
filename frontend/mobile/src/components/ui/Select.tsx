// HeroUI Native Select as a dropdown that opens directly beneath its trigger (popover, trigger width).
// Items can carry a leading glyph, a secondary line and a DM Mono meta value (e.g. "0.3 mi · 6 min").
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Select as HeroSelect } from 'heroui-native';
import { cn } from './cn';
import { tapHaptic } from './haptics';
import { Text } from './Text';
import { useTokens } from './tokens';

export type SelectItem = {
  value: string;
  label: string;
  description?: string;
  meta?: string;
  icon?: ReactNode;
};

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
  const t = useTokens();
  const selected = items.find((i) => i.value === value);
  return (
    <HeroSelect
      value={selected ? { value: selected.value, label: selected.label } : undefined}
      onValueChange={(opt) => {
        if (opt && !Array.isArray(opt)) {
          tapHaptic();
          onChange(opt.value);
        }
      }}
      onOpenChange={(open) => {
        if (open) tapHaptic();
      }}
      isDisabled={disabled}
      presentation="popover"
    >
      <HeroSelect.Trigger className={cn('min-h-12 gap-3! rounded-lg! px-3! py-2!', className)}>
        {selected?.icon}
        <View className="flex-1">
          <HeroSelect.Value placeholder={placeholder} numberOfLines={1} className="font-sans text-base" />
        </View>
        {selected?.meta ? <Text variant="mono">{selected.meta}</Text> : null}
        <HeroSelect.TriggerIndicator iconProps={{ color: t['ink-3'], size: 16 }} />
      </HeroSelect.Trigger>
      <HeroSelect.Portal>
        <HeroSelect.Overlay />
        <HeroSelect.Content
          presentation="popover"
          width="trigger"
          className="rounded-2xl! border border-hairline p-2!"
        >
          {items.map((item) => (
            <HeroSelect.Item
              key={item.value}
              value={item.value}
              label={item.label}
              className="min-h-12 gap-3! rounded-lg px-2! py-2! active:bg-surface-muted"
            >
              {item.icon}
              <View className="flex-1 gap-0.5">
                <HeroSelect.ItemLabel className="font-sans-medium text-ink" />
                {item.description ? <Text variant="small">{item.description}</Text> : null}
              </View>
              {item.meta ? <Text variant="mono">{item.meta}</Text> : null}
              <HeroSelect.ItemIndicator iconProps={{ color: t.accent, size: 16 }} />
            </HeroSelect.Item>
          ))}
        </HeroSelect.Content>
      </HeroSelect.Portal>
    </HeroSelect>
  );
}
