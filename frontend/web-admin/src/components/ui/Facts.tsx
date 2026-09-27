import type { ReactNode } from 'react';
import { cn } from '@heroui/react';

export interface Fact {
  label: string;
  value: ReactNode;
}

/** Label/value pairs as a description list, one hairline-separated row each. */
export function Facts({ items, className }: { items: Fact[]; className?: string }) {
  return (
    <dl className={cn('divide-y divide-hairline', className)}>
      {items.map((item) => (
        <div key={item.label} className="grid grid-cols-[minmax(8rem,11rem)_1fr] gap-3 py-2 first:pt-0 last:pb-0">
          <dt className="text-sm text-ink-2">{item.label}</dt>
          <dd className="min-w-0 break-words text-base text-ink">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
