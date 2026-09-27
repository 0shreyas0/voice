'use client';

import { cn, Table, type TableProps } from '@heroui/react';

// Collection elements must be HeroUI's own components (react-aria builds the table from them), so they
// are re-exported as-is; only the <Table> root carries the shared styling.
export { TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@heroui/react';

interface DataTableProps extends Omit<TableProps, 'isHeaderSticky' | 'isStriped'> {
  /** Rows respond to click/Enter (pair with `onRowAction`). */
  interactive?: boolean;
  /** Max height of the scroll area; the header stays pinned inside it. */
  maxHeightClass?: string;
}

/** HeroUI Table with a sticky header and striped rows (stripes = surface-muted). */
export function DataTable({ interactive = false, maxHeightClass, classNames, ...props }: DataTableProps) {
  return (
    <Table
      isHeaderSticky
      isStriped
      shadow="none"
      radius="none"
      classNames={{
        base: cn('min-w-0', classNames?.base),
        wrapper: cn('overflow-auto rounded-none bg-transparent p-0 shadow-none', maxHeightClass, classNames?.wrapper),
        table: cn('min-w-full', classNames?.table),
        thead: cn('[&>tr]:first:rounded-none [&>tr]:first:shadow-none after:hidden', classNames?.thead),
        th: cn(
          // 8px inner cell padding; 16px at the edges so the first/last columns line up with panel titles.
          'h-10 bg-surface px-2 first:pl-4 last:pr-4 text-2xs uppercase text-ink-2 first:rounded-none last:rounded-none',
          // Bottom hairline as an inset shadow: borders on a sticky header scroll away with the rows.
          'shadow-[inset_0_-1px_0_0_var(--ss-hairline-strong)]',
          classNames?.th,
        ),
        tr: cn(interactive && 'cursor-pointer', classNames?.tr),
        td: cn(
          'px-2 py-2 first:pl-4 last:pr-4 align-middle text-base text-ink first:before:rounded-none last:before:rounded-none before:rounded-none',
          interactive && 'group-hover/tr:before:bg-route-soft group-hover/tr:before:opacity-100',
          classNames?.td,
        ),
        emptyWrapper: cn('h-24 text-base text-ink-2', classNames?.emptyWrapper),
      }}
      {...props}
    />
  );
}
