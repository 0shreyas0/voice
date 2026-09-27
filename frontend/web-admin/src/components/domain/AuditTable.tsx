'use client';

import { Bot } from 'lucide-react';
import type { AuditEntry } from '../../api';
import { formatDateTime, formatDetails, humanize, shortId } from '../../format';
import { Chip } from '../ui/Chip';
import { TextLink } from '../ui/Link';
import { DataTable, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '../ui/Table';
import { Mono } from '../ui/Text';

const SYSTEM_EMAIL = 'system@silentsignal.internal';

export const TARGET_TYPE_LABELS: Record<string, string> = {
  admin_alert_records: 'Alerts',
  routing_rules: 'Routing rules',
  analytics_daily_rollup: 'Analytics rollup',
  admin_accounts: 'Admin accounts',
};

export function AuditTable({ entries }: { entries: AuditEntry[] }) {
  return (
    <DataTable aria-label="Audit entries" maxHeightClass="max-h-[min(70dvh,720px)]" classNames={{ table: 'min-w-[960px]' }}>
      <TableHeader>
        <TableColumn>When</TableColumn>
        <TableColumn>Actor</TableColumn>
        <TableColumn>Action</TableColumn>
        <TableColumn>Target</TableColumn>
        <TableColumn>Details</TableColumn>
      </TableHeader>
      <TableBody items={entries} emptyContent="No audit entries match these filters.">
        {(e) => (
          <TableRow key={e.id}>
            <TableCell>
              <Mono className="whitespace-nowrap text-sm">{formatDateTime(e.occurred_at)}</Mono>
            </TableCell>
            <TableCell>
              {e.actor_email === SYSTEM_EMAIL ? (
                <Chip tone="muted" icon={<Bot size={14} strokeWidth={2} aria-hidden />} title={SYSTEM_EMAIL}>
                  System
                </Chip>
              ) : (
                <span className="whitespace-nowrap">{e.actor_email ?? <Mono title={e.actor_id}>{shortId(e.actor_id)}</Mono>}</span>
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap">{humanize(e.action)}</TableCell>
            <TableCell>
              <span className="flex flex-col">
                <span className="text-sm whitespace-nowrap text-ink-2">{TARGET_TYPE_LABELS[e.target_type] ?? e.target_type}</span>
                {e.target_id &&
                  (e.target_type === 'admin_alert_records' ? (
                    <TextLink href={`/alerts/${encodeURIComponent(e.target_id)}`} title={e.target_id} className="font-mono text-sm">
                      {shortId(e.target_id)}
                    </TextLink>
                  ) : (
                    <Mono title={e.target_id} className="text-sm">
                      {shortId(e.target_id)}
                    </Mono>
                  ))}
              </span>
            </TableCell>
            <TableCell>
              <code className="block min-w-60 font-mono text-sm wrap-anywhere text-ink-2">{formatDetails(e.details)}</code>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </DataTable>
  );
}
