'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@heroui/react';
import type { DailyRollup } from '../../api';
import { formatDay, formatLongDay } from '../../format';

/*
 * Column chart over analytics_daily_rollup rows (one series, so no legend box: the panel title names it).
 * Series colour is cobalt (`route`), which passes the dataviz palette checks on both surfaces; teal fails the
 * chroma floor (light) and the lightness band (dark), so it is not used for data. Different measures get
 * separate charts (never a second y-axis); the Daily breakdown table is the accessible twin of every chart.
 */

function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? pow * 10);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return ticks;
}

interface ColumnChartProps {
  /** Ascending by day. */
  rows: DailyRollup[];
  /** Plotted value; null = no value that day (no column, tooltip says `nullText`). */
  value: (row: DailyRollup) => number | null;
  /** Text for a value in the tooltip and direct labels, e.g. "3 alerts". */
  describe: (row: DailyRollup, value: number) => string;
  /** Compact text for a value on the axis / column caps. */
  short?: (value: number) => string;
  seriesLabel: string;
  /** Shared top of scale (small multiples). */
  yMax?: number;
  plotHeight?: number;
  nullText?: string;
  extra?: (row: DailyRollup) => { label: string; value: string }[];
}

export function ColumnChart({
  rows,
  value,
  describe,
  short = (v) => v.toLocaleString(),
  seriesLabel,
  yMax,
  plotHeight = 192,
  nullText = 'No value',
  extra,
}: ColumnChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(rows.length - 1);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);

  const values = rows.map(value);
  const numeric = values.filter((v): v is number => v !== null);
  const max = Math.max(0, yMax ?? 0, ...numeric);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const pct = (v: number) => (top ? (v / top) * 100 : 0);
  const last = rows.length - 1;
  const peakValue = numeric.length ? Math.max(...numeric) : null;
  // Direct labels: the latest day and the peak; the peak's is dropped when it would collide with the latest's.
  const peakAt = peakValue !== null && peakValue > 0 ? values.indexOf(peakValue) : -1;
  const lastLabelled = (values[last] ?? 0) > 0;
  const peak = peakAt !== -1 && (peakAt === last || !lastLabelled || last - peakAt >= 3) ? peakAt : -1;
  const labelEvery = Math.max(1, Math.ceil(rows.length / 7));
  const current = Math.min(focusIndex, last);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last };
    if (!(e.key in moves)) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(last, moves[e.key]));
    setFocusIndex(next);
    slotRefs.current[next]?.focus();
  }

  return (
    // pt-4: headroom for the column-cap labels above a full-height column.
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 pt-4">
      {/* y-axis */}
      <div className="relative w-10 font-mono text-sm tabular-nums text-ink-2" style={{ height: plotHeight }} aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${pct(t)}%` }}>
            {short(t)}
          </span>
        ))}
      </div>

      {/* plot */}
      <div
        className="relative"
        style={{ height: plotHeight }}
        role="list"
        aria-label={`${seriesLabel}, one column per day. Use the arrow keys to move between days.`}
        onKeyDown={onKeyDown}
      >
        {ticks.map((t) => (
          <span
            key={t}
            aria-hidden
            className={cn('pointer-events-none absolute inset-x-0 h-px', t === 0 ? 'bg-hairline-strong' : 'bg-hairline')}
            style={{ bottom: `${pct(t)}%` }}
          />
        ))}
        <div className="absolute inset-0 flex gap-0.5">
          {rows.map((r, i) => {
            const v = values[i];
            const h = v === null ? 0 : pct(v);
            const isActive = active === i;
            const text = v === null ? nullText : describe(r, v);
            // Tooltip sits at the top of the plot beside the column, on the side with more room.
            const side = i < rows.length / 2 ? 'left-full ml-2' : 'right-full mr-2';
            return (
              <div
                key={r.day}
                ref={(el) => {
                  slotRefs.current[i] = el;
                }}
                role="listitem"
                tabIndex={i === current ? 0 : -1}
                aria-label={`${formatLongDay(r.day)}: ${text}`}
                className="relative flex h-full min-w-0 flex-1 justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-route"
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => {
                  setActive(i);
                  setFocusIndex(i);
                }}
                onBlur={() => setActive(null)}
              >
                {isActive && <span className="absolute inset-0 rounded-sm bg-route-soft" aria-hidden />}
                {v !== null && v > 0 && (
                  <span
                    aria-hidden
                    className="absolute bottom-0 w-full max-w-6 rounded-t-[4px] bg-route transition-[height] duration-200 ease-snap"
                    style={{ height: `${h}%` }}
                  />
                )}
                {(i === peak || i === last) && v !== null && v > 0 && (
                  <span
                    aria-hidden
                    className="absolute mb-1 font-mono text-sm leading-none whitespace-nowrap text-ink-2"
                    style={{ bottom: `${h}%` }}
                  >
                    {short(v)}
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute top-0 z-20 flex w-max max-w-60 flex-col gap-1 rounded-lg border border-hairline bg-surface px-3 py-2 shadow-large',
                      side,
                    )}
                  >
                    <span className="text-sm text-ink-2">{formatLongDay(r.day)}</span>
                    <span className="font-mono text-base font-medium text-ink">{text}</span>
                    <span className="flex items-center gap-2 text-sm text-ink-2">
                      <span className="h-0.5 w-3 rounded-full bg-route" />
                      {seriesLabel}
                    </span>
                    {extra && (
                      <span className="mt-1 grid grid-cols-[1fr_auto] gap-x-4 border-t border-hairline pt-1 text-sm">
                        {extra(r).map((row) => (
                          <span key={row.label} className="contents">
                            <span className="text-ink-2">{row.label}</span>
                            <span className="text-right font-mono text-ink">{row.value}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* x-axis */}
      <span aria-hidden />
      <div className="flex gap-0.5 pt-2 font-mono text-sm text-ink-2" aria-hidden>
        {rows.map((r, i) => (
          // Flex centring lets a label wider than its slot overflow evenly; the edge labels stay inside the plot.
          <span
            key={r.day}
            className={cn('flex min-w-0 flex-1', i === last ? 'justify-end' : i === 0 ? 'justify-start' : 'justify-center')}
          >
            <span className="whitespace-nowrap">{(last - i) % labelEvery === 0 ? formatDay(r.day) : ''}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
