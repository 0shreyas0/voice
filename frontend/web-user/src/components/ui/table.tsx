'use client';

import {
  Table as HeroTable,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  type TableProps,
} from '@heroui/react';
import { cx } from './cx';

// Header/body/row/cell are React Aria collection elements: re-exported as is.
export { TableBody, TableCell, TableColumn, TableHeader, TableRow };

/** Flat table: eyebrow headers, hairline row rules, no wrapper card (sits inside a Card). */
export function Table({ classNames, removeWrapper = true, ...props }: TableProps) {
  return (
    <HeroTable
      removeWrapper={removeWrapper}
      classNames={{
        ...classNames,
        base: cx('overflow-x-auto', classNames?.base),
        th: cx(
          'h-10 border-b border-hairline bg-transparent px-3 first:rounded-none first:ps-0 last:rounded-none last:pe-0',
          'text-tiny font-medium uppercase tracking-eyebrow text-ink-3',
          classNames?.th,
        ),
        td: cx(
          'border-b border-hairline px-3 py-3 align-middle text-medium text-ink first:ps-0 last:pe-0 group-last/tr:border-b-0',
          classNames?.td,
        ),
      }}
      {...props}
    />
  );
}
