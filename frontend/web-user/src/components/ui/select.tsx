'use client';

import { Select as HeroSelect, SelectItem, type SelectProps } from '@heroui/react';
import { cx } from './cx';

// SelectItem is a React Aria collection element: it must be HeroUI's own component, so it is re-exported as is.
export { SelectItem };

/** Bordered select, label on top, calm listbox (surface popover, cobalt selection). */
export function Select<T extends object>({ classNames, listboxProps, variant = 'bordered', ...props }: SelectProps<T>) {
  return (
    <HeroSelect<T>
      variant={variant}
      labelPlacement="outside-top"
      classNames={{
        ...classNames,
        label: cx('pb-2 text-small font-medium text-ink-2', classNames?.label),
        trigger: cx(
          'min-h-10 bg-surface-muted shadow-none',
          variant === 'bordered' &&
            'border-hairline-strong data-[hover=true]:border-ink-3 data-[open=true]:border-route data-[focus=true]:border-route',
          classNames?.trigger,
        ),
        value: cx('text-medium', classNames?.value),
        selectorIcon: cx('text-ink-3', classNames?.selectorIcon),
        popoverContent: cx('rounded-large border border-hairline bg-surface p-1 shadow-large', classNames?.popoverContent),
        helperWrapper: cx('px-0 pt-2 pb-0', classNames?.helperWrapper),
        description: cx('text-small text-ink-2', classNames?.description),
        errorMessage: cx('text-small', classNames?.errorMessage),
      }}
      listboxProps={{
        ...listboxProps,
        itemClasses: {
          ...listboxProps?.itemClasses,
          base: cx(
            'min-h-10 gap-3 rounded-medium px-3 py-2 text-ink',
            'data-[hover=true]:bg-surface-muted data-[hover=true]:text-ink',
            'data-[selectable=true]:focus:bg-surface-muted data-[selectable=true]:focus:text-ink',
            'data-[selected=true]:bg-route-soft',
            listboxProps?.itemClasses?.base,
          ),
          title: cx('text-medium', listboxProps?.itemClasses?.title),
          description: cx('text-small text-ink-2', listboxProps?.itemClasses?.description),
          selectedIcon: cx('text-route', listboxProps?.itemClasses?.selectedIcon),
        },
      }}
      {...props}
    />
  );
}
