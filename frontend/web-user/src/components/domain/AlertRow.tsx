'use client';

import NextLink from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { Alert } from '@/api';
import { Mono } from '@/components/ui/text';
import { formatDateTime, truncate } from '@/format';
import { ResolutionChip, TestChip } from './AlertChips';

/** One alert in a list: time, outcome, summary. The whole row links to the detail page. */
export default function AlertRow({ alert: a, summaryLength = 180 }: { alert: Alert; summaryLength?: number }) {
  return (
    <li>
      <NextLink
        href={`/alerts/${encodeURIComponent(a.id)}`}
        className="group flex items-center gap-4 px-4 py-4 transition-colors duration-200 ease-calm hover:bg-surface-muted focus-visible:-outline-offset-2 sm:px-6"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Mono tabular className="text-small text-ink">
              {formatDateTime(a.triggered_at)}
            </Mono>
            <ResolutionChip resolution={a.resolution} />
            {a.is_test && <TestChip />}
          </div>
          <p className={a.summary_text ? 'text-medium text-ink-2' : 'text-small text-ink-3'}>
            {a.summary_text ? truncate(a.summary_text, summaryLength) : 'No summary available — open to see the details.'}
          </p>
        </div>
        <ChevronRight
          aria-hidden="true"
          className="size-4 text-ink-3 transition-transform duration-200 ease-calm group-hover:translate-x-0.5"
        />
      </NextLink>
    </li>
  );
}
