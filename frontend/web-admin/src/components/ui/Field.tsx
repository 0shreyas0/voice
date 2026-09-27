'use client';

import {
  cn,
  Input as HeroInput,
  Select as HeroSelect,
  Switch as HeroSwitch,
  Textarea as HeroTextarea,
  type InputProps,
  type SelectProps,
  type SwitchProps,
  type TextAreaProps,
} from '@heroui/react';

export { SelectItem } from '@heroui/react';

type Slots = Record<string, string | undefined>;

/** Appends caller classNames (HeroUI slot → classes) to the defaults, slot by slot. */
function mergeSlots<T extends Slots>(base: T, extra?: object): T {
  if (!extra) return base;
  const out: Slots = { ...base };
  for (const [key, value] of Object.entries(extra)) out[key] = cn(base[key], value as string | undefined);
  return out as T;
}

// Shared field chrome: label above, 40px control on the muted inset fill, hairline border,
// cobalt focus, sand (HeroUI "danger") border + message when invalid.
const LABEL = 'pb-1 text-sm font-medium text-ink-2';
const HELP = { description: 'text-sm text-ink-2', errorMessage: 'text-sm text-invalid' };

const INPUT_SLOTS = {
  label: LABEL,
  inputWrapper:
    'h-10 min-h-10 rounded-lg border-1 border-hairline-strong bg-surface-muted shadow-none data-[hover=true]:border-ink-3 group-data-[focus=true]:border-route',
  input: 'text-base text-ink placeholder:text-ink-3',
  ...HELP,
};

/** HeroUI Input, `variant="bordered"`. Pass backend errors through `isInvalid` + `errorMessage`. */
export function Input({ classNames, ...props }: InputProps) {
  return <HeroInput variant="bordered" labelPlacement="outside-top" radius="md" classNames={mergeSlots(INPUT_SLOTS, classNames)} {...props} />;
}

const TEXTAREA_SLOTS = {
  ...INPUT_SLOTS,
  inputWrapper:
    'h-auto min-h-10 rounded-lg border-1 border-hairline-strong bg-surface-muted py-2 shadow-none data-[hover=true]:border-ink-3 group-data-[focus=true]:border-route',
};

export function Textarea({ classNames, ...props }: TextAreaProps) {
  return <HeroTextarea variant="bordered" labelPlacement="outside" radius="md" classNames={mergeSlots(TEXTAREA_SLOTS, classNames)} {...props} />;
}

const SELECT_SLOTS = {
  label: LABEL,
  trigger:
    'h-10 min-h-10 rounded-lg border-1 border-hairline-strong bg-surface-muted shadow-none data-[hover=true]:border-ink-3 data-[open=true]:border-route data-[focus=true]:border-route',
  value: 'text-base text-ink-2 group-data-[has-value=true]:text-ink',
  selectorIcon: 'text-ink-2',
  popoverContent: 'rounded-lg border border-hairline bg-surface p-1 shadow-large',
  listbox: 'p-0',
  ...HELP,
};

const LISTBOX_ITEM = {
  base: 'min-h-10 rounded-md px-3 text-ink data-[hover=true]:bg-surface-muted data-[focus-visible=true]:bg-surface-muted data-[selectable=true]:focus:bg-surface-muted',
  title: 'text-base',
  description: 'text-sm text-ink-2',
};

/** HeroUI Select (bordered, label above, 40px rows). Children are `<SelectItem>`s. */
export function Select<T extends object>({ classNames, listboxProps, ...props }: SelectProps<T>) {
  return (
    <HeroSelect<T>
      variant="bordered"
      labelPlacement="outside-top"
      radius="md"
      classNames={mergeSlots(SELECT_SLOTS, classNames)}
      listboxProps={{ itemClasses: LISTBOX_ITEM, ...listboxProps }}
      {...props}
    />
  );
}

/** HeroUI Switch with the teal accent; the label is part of a ≥40px hit area. */
export function Toggle({ classNames, children, ...props }: SwitchProps) {
  return (
    <HeroSwitch
      size="sm"
      classNames={mergeSlots(
        {
          base: 'min-h-10 gap-1',
          wrapper: 'bg-hairline-strong group-data-[selected=true]:bg-accent',
          thumb: 'bg-white shadow-small',
          label: 'text-base text-ink-2',
        },
        classNames,
      )}
      {...props}
    >
      {children}
    </HeroSwitch>
  );
}
