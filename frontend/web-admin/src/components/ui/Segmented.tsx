'use client';

import { Button, ButtonGroup, cn } from '@heroui/react';

interface SegmentedProps<T extends string | number> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** A row of mutually exclusive presets (40px toggle buttons with aria-pressed). */
export function Segmented<T extends string | number>({ label, options, value, onChange }: SegmentedProps<T>) {
  return (
    <ButtonGroup
      role="group"
      aria-label={label}
      radius="md"
      className="divide-x divide-hairline-strong overflow-hidden rounded-lg border border-hairline-strong"
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Button
            key={String(o.value)}
            size="md"
            aria-pressed={selected}
            onPress={() => onChange(o.value)}
            className={cn(
              'h-10 min-w-16 px-3 text-base font-medium transition-colors duration-200 ease-snap',
              selected ? 'bg-route-soft text-route' : 'bg-surface text-ink-2 data-[hover=true]:bg-surface-muted data-[hover=true]:text-ink',
            )}
          >
            {o.label}
          </Button>
        );
      })}
    </ButtonGroup>
  );
}
