'use client';

import { Fragment } from 'react';
import { useRouter } from 'next/navigation';
import type { AdminAlert } from '../../api';
import { formatDateTime, formatRelative, isNum, mapsLink, shortId, signalParts } from '../../format';
import { ExternalLink, TextLink } from '../ui/Link';
import { DataTable, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '../ui/Table';
import { Mono } from '../ui/Text';
import { SeverityBadge, StatusBadge, TestChip } from './Badges';

const alertHref = (id: string) => `/alerts/${encodeURIComponent(id)}`;

function Signals({ alert }: { alert: AdminAlert }) {
  const parts = signalParts(alert.confidence_breakdown);
  if (parts.length === 0) return <span className="text-ink-2">—</span>;
  return (
    <span className="block min-w-52 text-base text-ink">
      {parts.map((p, i) => (
        <Fragment key={p.label}>
          {i > 0 && <span className="text-ink-3"> · </span>}
          {/* One unbreakable unit per signal: lines wrap only between signals. */}
          <span className="whitespace-nowrap">
            {p.label}
            {p.value && (
              <>
                {' '}
                <Mono>{p.value}</Mono>
              </>
            )}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

/** Open alerts, newest first. Click or Enter on a row opens the incident. */
export function AlertTriageTable({ alerts }: { alerts: AdminAlert[] }) {
  const router = useRouter();
  const now = Date.now();

  return (
    <DataTable
      aria-label="Active alerts"
      interactive
      maxHeightClass="max-h-[min(70dvh,720px)]"
      // Narrow screens scroll the table sideways instead of squeezing every column into tall rows.
      classNames={{ table: 'min-w-[1080px]' }}
      onRowAction={(key) => router.push(alertHref(String(key)))}
    >
      <TableHeader>
        <TableColumn>Severity</TableColumn>
        <TableColumn>Status</TableColumn>
        <TableColumn>Alert</TableColumn>
        <TableColumn>Triggered</TableColumn>
        <TableColumn>Signals</TableColumn>
        <TableColumn align="end">Score</TableColumn>
        <TableColumn>Assigned to</TableColumn>
        <TableColumn>Location</TableColumn>
      </TableHeader>
      <TableBody items={alerts} emptyContent="No active alerts. All clear.">
        {(a) => {
          const b = a.confidence_breakdown;
          const link = mapsLink(a.location_lat, a.location_lng);
          return (
            <TableRow key={a.id}>
              <TableCell>
                <SeverityBadge severity={a.severity} />
              </TableCell>
              <TableCell>
                <span className="flex flex-wrap items-center gap-1">
                  <StatusBadge status={a.status} />
                  {a.is_test && <TestChip />}
                </span>
              </TableCell>
              <TableCell>
                <TextLink href={alertHref(a.id)} isolate title={a.id} className="font-mono">
                  {shortId(a.id)}
                </TextLink>
              </TableCell>
              <TableCell>
                <span className="block whitespace-nowrap text-ink">{formatRelative(a.triggered_at, now)}</span>
                <Mono className="block whitespace-nowrap text-sm text-ink-2">{formatDateTime(a.triggered_at)}</Mono>
              </TableCell>
              <TableCell>
                <Signals alert={a} />
              </TableCell>
              <TableCell className="text-right whitespace-nowrap">
                {isNum(b?.score) ? (
                  <>
                    <Mono className="text-ink">{b.score.toFixed(2)}</Mono>
                    {isNum(b.threshold) && <Mono className="text-sm text-ink-2" title="Threshold">/{b.threshold.toFixed(2)}</Mono>}
                  </>
                ) : (
                  <span className="text-ink-2">—</span>
                )}
              </TableCell>
              <TableCell>
                {a.assigned_operator_email ?? <span className="text-ink-2">Unassigned</span>}
              </TableCell>
              <TableCell>
                {link ? (
                  <span className="flex flex-col">
                    <Mono className="whitespace-nowrap text-sm text-ink">
                      {a.location_lat}, {a.location_lng}
                    </Mono>
                    <ExternalLink href={link} isolate className="text-sm">
                      Map
                    </ExternalLink>
                  </span>
                ) : (
                  <span className="text-ink-2">—</span>
                )}
              </TableCell>
            </TableRow>
          );
        }}
      </TableBody>
    </DataTable>
  );
}
