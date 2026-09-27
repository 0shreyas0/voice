'use client';

import { useState } from 'react';
import type { ConfidenceBreakdown } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { cx } from '@/components/ui/cx';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/table';
import { Mono } from '@/components/ui/text';
import { formatSeconds, humanize, percent } from '@/format';

/**
 * Confidence breakdown for one alert (dataviz skill):
 * - stress + breathing share a 0–1 scale -> one single-series bar chart in the accent (no legend: the title names it);
 * - the combined score against its threshold -> a meter on a same-ramp track;
 * - silence (seconds) and code word (yes/no) are different units -> stat tiles, never a second axis;
 * - every value is also in the table view; tooltips enhance, never gate.
 */

interface Bar {
  key: string;
  label: string;
  value: number;
  help: string;
}

interface Row {
  key: string;
  label: string;
  value: string;
}

const TICKS = [0, 0.25, 0.5, 0.75, 1];

const INDICATOR_LABELS: Record<string, string> = {
  stress: 'Vocal stress',
  breathing: 'Breathing irregularity',
  silence: 'Silence',
  silence_seconds: 'Silence',
  codeword: 'Code word',
  codeword_used: 'Code word',
  manual: 'Manual hold',
  manual_trigger: 'Manual hold',
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function BarChart({ bars }: { bars: Bar[] }) {
  const [active, setActive] = useState<string | null>(null);

  return (
    <div role="list" aria-label="Signal levels from 0 to 100 percent" className="flex flex-col gap-3">
      {bars.map((b) => {
        const pct = b.value * 100;
        const labelInside = b.value > 0.85;
        return (
          <div
            key={b.key}
            role="listitem"
            tabIndex={0}
            aria-label={`${b.label}: ${percent(b.value)}. ${b.help}`}
            className="group flex flex-col gap-2 rounded-small outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-route sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-4"
            onPointerEnter={() => setActive(b.key)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(b.key)}
            onBlur={() => setActive(null)}
          >
            <span aria-hidden="true" className="text-small text-ink-2">
              {b.label}
            </span>
            <div aria-hidden="true" className="relative h-6">
              {TICKS.map((t) => (
                <span
                  key={t}
                  className={cx('absolute inset-y-0 w-px', t === 0 ? 'bg-hairline-strong' : 'bg-hairline')}
                  style={{ left: `${t * 100}%` }}
                />
              ))}
              <span
                className={cx(
                  'absolute top-1 left-0 h-4 rounded-e-sm bg-accent transition-[filter] duration-200 ease-calm',
                  active === b.key && 'brightness-110',
                )}
                style={{ width: `${pct}%` }}
              />
              <span
                className={cx(
                  'absolute top-0 flex h-6 items-center font-mono text-small tabular-nums',
                  labelInside ? '-translate-x-full pe-2 text-on-accent' : 'ps-2 text-ink',
                )}
                style={{ left: `${pct}%` }}
              >
                {percent(b.value)}
              </span>
              {active === b.key && (
                <span
                  className="pointer-events-none absolute bottom-full z-10 mb-2 flex w-56 flex-col gap-1 rounded-medium border border-hairline bg-surface p-3 shadow-medium"
                  style={{ left: `${pct}%`, transform: `translateX(${b.value > 0.6 ? '-100%' : '-12%'})` }}
                >
                  <span className="font-mono text-h3 text-ink">{percent(b.value)}</span>
                  <span className="flex items-center gap-2 text-small text-ink-2">
                    <span className="h-0.5 w-3 rounded-full bg-accent" />
                    {b.label}
                  </span>
                  <span className="text-small text-ink-3">{b.help}</span>
                </span>
              )}
            </div>
          </div>
        );
      })}
      <div aria-hidden="true" className="flex flex-col sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
        <span className="hidden sm:block" />
        <div className="relative h-4">
          {TICKS.map((t, i) => (
            <span
              key={t}
              className={cx(
                'absolute top-0 font-mono text-tiny tabular-nums text-ink-3',
                i === 0 ? '' : i === TICKS.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
              )}
              style={{ left: `${t * 100}%` }}
            >
              {t * 100}%
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScoreMeter({ score, threshold, sensitivity }: { score: number; threshold: number | null; sensitivity: string | null }) {
  const max = Math.max(1, score, threshold ?? 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-small text-ink-2">Combined score</span>
        <Mono className="text-h2 text-ink">{score.toFixed(2)}</Mono>
      </div>
      <div
        role="meter"
        aria-label="Combined score"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={score}
        aria-valuetext={
          threshold !== null ? `${score.toFixed(2)} against a threshold of ${threshold.toFixed(2)}` : score.toFixed(2)
        }
        className="relative h-2 rounded-full bg-accent-soft"
      >
        <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${(score / max) * 100}%` }} />
        {threshold !== null && (
          <span
            aria-hidden="true"
            className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-ink"
            style={{ left: `${(threshold / max) * 100}%` }}
          />
        )}
      </div>
      <p className="text-small text-ink-2">
        {threshold !== null ? (
          <>
            Threshold <Mono>{threshold.toFixed(2)}</Mono>
          </>
        ) : (
          'No threshold recorded'
        )}
        {sensitivity && <> at {sensitivity} sensitivity</>}.
      </p>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-medium bg-surface-muted p-4">
      <span className="text-small text-ink-2">{label}</span>
      <Mono className="text-h2 text-ink">{value}</Mono>
    </div>
  );
}

export default function ConfidenceChart({ breakdown }: { breakdown: ConfidenceBreakdown | null }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');

  if (!breakdown) {
    return (
      <Card as="section" aria-labelledby="signals-title">
        <CardHeader titleId="signals-title" eyebrow="Confidence breakdown" title="What was detected" />
        <CardBody>
          <p className="text-medium text-ink-2">No signal details were recorded for this alert.</p>
        </CardBody>
      </Card>
    );
  }

  const bars: Bar[] = [];
  if (isNum(breakdown.stress)) {
    bars.push({ key: 'stress', label: 'Vocal stress', value: clamp01(breakdown.stress), help: '0% calm · 100% highly strained' });
  }
  if (isNum(breakdown.breathing)) {
    bars.push({
      key: 'breathing',
      label: 'Breathing irregularity',
      value: clamp01(breakdown.breathing),
      help: '0% steady · 100% very irregular',
    });
  }
  const silence = isNum(breakdown.silence_seconds) ? breakdown.silence_seconds : null;
  const codeword = typeof breakdown.codeword_used === 'boolean' ? breakdown.codeword_used : null;
  const manual = breakdown.manual_trigger === true;
  const indicators = Array.isArray(breakdown.indicators)
    ? breakdown.indicators.filter((s): s is string => typeof s === 'string')
    : [];
  const score = isNum(breakdown.score) ? breakdown.score : null;
  const threshold = isNum(breakdown.threshold) ? breakdown.threshold : null;
  const sensitivity = typeof breakdown.sensitivity_level === 'string' ? breakdown.sensitivity_level : null;

  const rows: Row[] = [
    ...bars.map((b) => ({ key: b.key, label: b.label, value: percent(b.value) })),
    ...(silence !== null ? [{ key: 'silence', label: 'Silence', value: formatSeconds(silence) }] : []),
    ...(codeword !== null ? [{ key: 'codeword', label: 'Code word', value: codeword ? 'Used' : 'Not used' }] : []),
    ...(manual ? [{ key: 'manual', label: 'Manual hold', value: 'Held' }] : []),
    ...(score !== null
      ? [
          {
            key: 'score',
            label: 'Combined score',
            value: `${score.toFixed(2)}${threshold !== null ? ` (threshold ${threshold.toFixed(2)})` : ''}`,
          },
        ]
      : []),
  ];

  return (
    <Card as="section" aria-labelledby="signals-title">
      <CardHeader
        titleId="signals-title"
        eyebrow="Confidence breakdown"
        title="What was detected"
        actions={
          <Button tone="route" aria-pressed={view === 'table'} onPress={() => setView(view === 'chart' ? 'table' : 'chart')}>
            {view === 'chart' ? 'View as table' : 'View as chart'}
          </Button>
        }
      />
      <CardBody className="flex flex-col gap-6">
        {view === 'chart' ? (
          <>
            {bars.length > 0 && <BarChart bars={bars} />}
            {score !== null && <ScoreMeter score={score} threshold={threshold} sensitivity={sensitivity} />}
            {(silence !== null || codeword !== null || manual) && (
              <div className="grid grid-cols-2 gap-3">
                {silence !== null && <StatTile label="Silence" value={formatSeconds(silence)} />}
                {codeword !== null && <StatTile label="Code word" value={codeword ? 'Used' : 'Not used'} />}
                {manual && <StatTile label="Manual hold" value="Held" />}
              </div>
            )}
          </>
        ) : (
          <Table aria-label="Signals recorded for this alert">
            <TableHeader>
              <TableColumn>Signal</TableColumn>
              <TableColumn align="end">Value</TableColumn>
            </TableHeader>
            <TableBody items={rows}>
              {(row) => (
                <TableRow key={row.key}>
                  <TableCell>{row.label}</TableCell>
                  <TableCell className="text-end">
                    <Mono tabular>{row.value}</Mono>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}

        {indicators.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-small text-ink-2">Signals that counted</span>
            {indicators.map((s) => (
              <Chip key={s} tone="neutral">
                {INDICATOR_LABELS[s] ?? humanize(s)}
              </Chip>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
