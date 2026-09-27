import { Bot } from 'lucide-react';
import type { AlertStatus, AuditEntry } from '../../api';
import { formatDateTime, humanize, STATUS_LABELS } from '../../format';
import { Chip } from '../ui/Chip';
import { Caption, Mono } from '../ui/Text';
import { StatusBadge } from './Badges';

// Automated actions (routing engine, queue consumer) are audited under this account (CONTRACTS.md §0/§6).
const SYSTEM_EMAIL = 'system@silentsignal.internal';

const isStatus = (v: unknown): v is AlertStatus => typeof v === 'string' && v in STATUS_LABELS;

function detailValue(value: unknown): string {
  if (value === null) return 'null';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** An alert's audit entries in the order the API returns them (oldest first). Read-only. */
export function AuditTimeline({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <Caption>No actions recorded yet.</Caption>;

  return (
    <ol className="flex flex-col">
      {entries.map((e, i) => {
        const d = e.details ?? {};
        const from = d.from;
        const to = d.to;
        const rest = Object.entries(d).filter(([key]) => key !== 'from' && key !== 'to');
        const isSystem = e.actor_email === SYSTEM_EMAIL;
        return (
          <li key={e.id} className="relative pb-4 pl-6 last:pb-0">
            {i < entries.length - 1 && <span className="absolute top-6 bottom-0 left-[3.5px] w-px bg-hairline-strong" aria-hidden />}
            <span className="absolute top-2 left-0 size-2 rounded-full bg-ink-2" aria-hidden />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-lg text-ink">{humanize(e.action)}</span>
              <Mono className="text-sm text-ink-2">{formatDateTime(e.occurred_at)}</Mono>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              {isSystem ? (
                <Chip tone="muted" icon={<Bot size={14} strokeWidth={2} aria-hidden />} title={SYSTEM_EMAIL}>
                  System
                </Chip>
              ) : (
                <span className="wrap-anywhere">{e.actor_email ?? <Mono>{e.actor_id}</Mono>}</span>
              )}
              {(from !== undefined || to !== undefined) && (
                <span className="flex items-center gap-1">
                  {isStatus(from) ? <StatusBadge status={from} /> : from !== undefined && <Mono>{detailValue(from)}</Mono>}
                  <span aria-hidden>→</span>
                  <span className="sr-only">to</span>
                  {isStatus(to) ? <StatusBadge status={to} /> : to !== undefined && <Mono>{detailValue(to)}</Mono>}
                </span>
              )}
            </div>
            {rest.length > 0 && (
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg bg-surface-muted px-3 py-2 font-mono text-sm">
                {rest.map(([key, value]) => (
                  <div key={key} className="contents">
                    <dt className="text-ink-2">{key}</dt>
                    <dd className="wrap-anywhere text-ink">{detailValue(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        );
      })}
    </ol>
  );
}
