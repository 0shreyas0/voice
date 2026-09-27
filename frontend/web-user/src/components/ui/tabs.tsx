'use client';

import { Tab, Tabs as HeroTabs, type TabsProps } from '@heroui/react';
import { cx } from './cx';

// Tab is a React Aria collection element: re-exported as is.
export { Tab };

/** Segmented control on a muted inset; the selected segment is a raised surface. */
export function Tabs({ classNames, ...props }: TabsProps) {
  return (
    <HeroTabs
      variant="solid"
      radius="md"
      fullWidth
      classNames={{
        ...classNames,
        tabList: cx('gap-1 bg-surface-muted p-1', classNames?.tabList),
        tab: cx('h-10', classNames?.tab),
        cursor: cx('bg-surface shadow-small dark:bg-surface', classNames?.cursor),
        tabContent: cx('text-medium font-medium text-ink-2 group-data-[selected=true]:text-ink', classNames?.tabContent),
        panel: cx('px-0 py-0', classNames?.panel),
      }}
      {...props}
    />
  );
}
