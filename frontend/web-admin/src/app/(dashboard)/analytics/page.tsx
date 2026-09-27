'use client';

import { useEffect, useState } from 'react';
import { cn } from '@heroui/react';
import { RefreshCw } from 'lucide-react';
import { actionError, api, errorMessage, hasRole, type DailyRollup } from '../../../api';
import { useAuth } from '../../../auth';
import { ColumnChart } from '../../../components/domain/DailyChart';
import { KpiRow, KpiTile } from '../../../components/domain/KpiTile';
import { Button } from '../../../components/ui/Button';
import { Notice } from '../../../components/ui/Notice';
import { Panel } from '../../../components/ui/Panel';
import { Segmented } from '../../../components/ui/Segmented';
import { DataTable, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '../../../components/ui/Table';
import { Caption, Mono, PageHeader } from '../../../components/ui/Text';
import { formatLongDay, formatSeconds, toNumber } from '../../../format';

const RANGES = [7, 30, 90].map((d) => ({ value: d, label: `${d} days` }));

type CountKey = 'total_alerts' | 'alerts_cancelled' | 'alerts_confirmed' | 'alerts_escalated';

const OUTCOMES: { key: CountKey; title: string; note: string }[] = [
  { key: 'alerts_cancelled', title: 'Cancelled by user', note: 'resolution = cancelled' },
  { key: 'alerts_confirmed', title: 'Confirmed', note: 'resolution = confirmed' },
  { key: 'alerts_escalated', title: 'Ever escalated', note: 'moved to escalated at any point' },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** Unit for the resolution-time axis, picked from the largest value so ticks stay readable. */
function timeUnit(maxSeconds: number) {
  if (maxSeconds >= 7200) return { div: 3600, suffix: 'h', name: 'hours' };
  if (maxSeconds >= 120) return { div: 60, suffix: 'min', name: 'minutes' };
  return { div: 1, suffix: 's', name: 'seconds' };
}

export default function AnalyticsPage() {
  const { session } = useAuth();
  const role = session?.admin.role;
  const canRun = hasRole(role, 'admin');

  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<DailyRollup[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [running, setRunning] = useState(false);
  const [runMsg, setRunMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .analyticsDaily(days)
      .then((r) => {
        if (cancelled) return;
        setRows(r);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days, reloadKey]);

  async function runRollup() {
    setRunning(true);
    setRunMsg(null);
    try {
      const row = await api.runRollup();
      setRunMsg({ ok: true, text: `Rollup finished for ${row?.day ? formatLongDay(row.day) : 'today'}.` });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setRunMsg({ ok: false, text: actionError(err, role) });
    } finally {
      setRunning(false);
    }
  }

  const ascending = [...(rows ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  const newestFirst = [...ascending].reverse();
  const sum = (key: CountKey) => (rows ? ascending.reduce((acc, r) => acc + (r[key] ?? 0), 0) : null);
  const outcomeMax = Math.max(0, ...ascending.flatMap((r) => OUTCOMES.map((o) => r[o.key] ?? 0)));
  const resolution = ascending.map((r) => toNumber(r.avg_resolution_seconds));
  const unit = timeUnit(Math.max(0, ...resolution.filter((v): v is number => v !== null)));
  const hasRows = ascending.length > 0;

  return (
    <>
      <PageHeader
        eyebrow="Reporting"
        title="Analytics"
        description="Daily figures from the analytics rollup, recomputed on a schedule. Days are UTC dates; test alerts are excluded; days without a rollup row are not shown."
      />

      {/* One filter row, above everything it scopes. */}
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Range" options={RANGES} value={days} onChange={setDays} />
        {canRun && (
          <Button isLoading={running} startContent={!running && <RefreshCw size={16} strokeWidth={2} aria-hidden />} onPress={runRollup}>
            Run rollup now
          </Button>
        )}
      </div>

      {runMsg && <Notice tone={runMsg.ok ? 'success' : 'caution'}>{runMsg.text}</Notice>}
      {error && <Notice tone="caution">{error}</Notice>}
      {!rows && !error && <Caption>Loading…</Caption>}

      {rows && (
        // A refetch keeps the previous render at reduced opacity: no skeleton, no layout jump.
        <div className={cn('flex flex-col gap-6 transition-opacity duration-200 ease-snap', loading && 'opacity-60')} aria-busy={loading}>
          <KpiRow label={`Totals for the last ${days} days`}>
            <KpiTile label="Total alerts" value={sum('total_alerts')} hint={`Last ${days} days`} />
            <KpiTile label="Cancelled by user" value={sum('alerts_cancelled')} hint={`Last ${days} days`} />
            <KpiTile label="Confirmed" value={sum('alerts_confirmed')} hint={`Last ${days} days`} />
            <KpiTile label="Ever escalated" value={sum('alerts_escalated')} hint={`Last ${days} days`} />
          </KpiRow>

          {!hasRows ? (
            <Panel title="No data" titleId="no-data-title">
              <Caption>
                No rollup rows in this range yet.{canRun ? ' Run the rollup to compute today’s figures.' : ''}
              </Caption>
            </Panel>
          ) : (
            <>
              <Panel title="Alerts per day" titleId="chart-total-title">
                <ColumnChart
                  rows={ascending}
                  value={(r) => r.total_alerts ?? 0}
                  describe={(_, v) => plural(v, 'alert')}
                  seriesLabel="Total alerts"
                  extra={(r) => [
                    { label: 'Cancelled', value: String(r.alerts_cancelled ?? 0) },
                    { label: 'Confirmed', value: String(r.alerts_confirmed ?? 0) },
                    { label: 'Ever escalated', value: String(r.alerts_escalated ?? 0) },
                    { label: 'Avg resolution', value: formatSeconds(toNumber(r.avg_resolution_seconds)) },
                  ]}
                />
              </Panel>

              <Panel title="Outcomes per day" titleId="chart-outcomes-title" eyebrow="Shared scale">
                <Caption className="mb-4">
                  Escalations overlap the other two (an escalated alert can later be confirmed), so these are separate
                  charts rather than one stack.
                </Caption>
                <div className="grid gap-6 lg:grid-cols-3">
                  {OUTCOMES.map((o) => (
                    <figure key={o.key} className="flex min-w-0 flex-col gap-2">
                      <figcaption>
                        <span className="block text-lg text-ink">{o.title}</span>
                        <Mono className="text-sm text-ink-2">{o.note}</Mono>
                      </figcaption>
                      <ColumnChart
                        rows={ascending}
                        value={(r) => r[o.key] ?? 0}
                        describe={(_, v) => plural(v, 'alert')}
                        seriesLabel={o.title}
                        yMax={outcomeMax}
                        plotHeight={128}
                      />
                    </figure>
                  ))}
                </div>
              </Panel>

              <Panel title="Average resolution time" titleId="chart-resolution-title" eyebrow={`Axis in ${unit.name}`}>
                <ColumnChart
                  rows={ascending}
                  value={(r) => {
                    const s = toNumber(r.avg_resolution_seconds);
                    return s === null ? null : s / unit.div;
                  }}
                  describe={(r) => formatSeconds(toNumber(r.avg_resolution_seconds))}
                  short={(v) => `${Number.isInteger(v) ? v : v.toFixed(1)} ${unit.suffix}`}
                  seriesLabel="Mean time from trigger to resolution"
                  nullText="No resolved alerts"
                />
              </Panel>

              <Panel title="Daily breakdown" titleId="table-title" eyebrow="Table view" flush>
                <DataTable aria-label="Daily breakdown" maxHeightClass="max-h-[560px]">
                  <TableHeader>
                    <TableColumn>Day (UTC)</TableColumn>
                    <TableColumn align="end">Total</TableColumn>
                    <TableColumn align="end">Cancelled</TableColumn>
                    <TableColumn align="end">Confirmed</TableColumn>
                    <TableColumn align="end">Ever escalated</TableColumn>
                    <TableColumn align="end">Avg resolution</TableColumn>
                  </TableHeader>
                  <TableBody items={newestFirst}>
                    {(r) => (
                      <TableRow key={r.day}>
                        <TableCell>{formatLongDay(r.day)}</TableCell>
                        <TableCell className="text-right">
                          <Mono>{r.total_alerts ?? 0}</Mono>
                        </TableCell>
                        <TableCell className="text-right">
                          <Mono>{r.alerts_cancelled ?? 0}</Mono>
                        </TableCell>
                        <TableCell className="text-right">
                          <Mono>{r.alerts_confirmed ?? 0}</Mono>
                        </TableCell>
                        <TableCell className="text-right">
                          <Mono>{r.alerts_escalated ?? 0}</Mono>
                        </TableCell>
                        <TableCell className="text-right">
                          <Mono>{formatSeconds(toNumber(r.avg_resolution_seconds))}</Mono>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </DataTable>
              </Panel>
            </>
          )}
        </div>
      )}
    </>
  );
}
