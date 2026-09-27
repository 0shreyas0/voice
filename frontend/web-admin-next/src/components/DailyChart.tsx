import { useState } from 'react';
import type { DailyRollup } from '../api';
import { formatDay, formatLongDay, formatSeconds, toNumber } from '../format';

/**
 * Alerts per day from analytics_daily_rollup (single series -> slot-1 hue, no legend; the card title names it).
 * Outcome counts and resolution time are different measures, so they live in the tooltip and the
 * table view instead of a second axis.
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

export default function DailyChart({ rows }: { rows: DailyRollup[] }) {
  const [active, setActive] = useState<number | null>(null);
  const values = rows.map((r) => r.total_alerts ?? 0);
  const max = Math.max(0, ...values);
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const peak = values.indexOf(max);
  const last = rows.length - 1;
  const labelEvery = Math.max(1, Math.ceil(rows.length / 8));
  const pct = (v: number) => (top ? (v / top) * 100 : 0);

  return (
    <div className="col-chart">
      <div className="col-y" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ bottom: `${pct(t)}%` }}>
            {t.toLocaleString()}
          </span>
        ))}
      </div>
      <div className="col-plot" role="list" aria-label="Alerts per day">
        {ticks.map((t) => (
          <span key={t} className={t === 0 ? 'col-baseline' : 'col-grid'} style={{ bottom: `${pct(t)}%` }} aria-hidden="true" />
        ))}
        {rows.map((r, i) => {
          const v = values[i];
          const h = pct(v);
          // Tooltip sits at the top of the plot beside the column (never over it), on the side with more room.
          const side = i < rows.length / 2 ? 'right' : 'left';
          return (
            <div
              key={r.day}
              role="listitem"
              tabIndex={0}
              aria-label={`${formatLongDay(r.day)}: ${v} alert${v === 1 ? '' : 's'}`}
              className={`col-slot${active === i ? ' is-active' : ''}`}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            >
              <span className="col" style={{ height: `${h}%` }} aria-hidden="true" />
              {(i === peak || i === last) && v > 0 && (
                <span className="col-cap" style={{ bottom: `${h}%` }} aria-hidden="true">
                  {v}
                </span>
              )}
              {active === i && (
                <span className={`viz-tooltip tt-${side}`} aria-hidden="true">
                  <span className="tt-date">{formatLongDay(r.day)}</span>
                  <span className="tt-value">
                    {v} alert{v === 1 ? '' : 's'}
                  </span>
                  <span className="tt-label">
                    <span className="tt-key" />
                    Total alerts
                  </span>
                  <span className="tt-rows">
                    <span>Cancelled</span>
                    <strong>{r.alerts_cancelled ?? 0}</strong>
                    <span>Confirmed</span>
                    <strong>{r.alerts_confirmed ?? 0}</strong>
                    <span>Escalated</span>
                    <strong>{r.alerts_escalated ?? 0}</strong>
                    <span>Avg resolution</span>
                    <strong>{formatSeconds(toNumber(r.avg_resolution_seconds))}</strong>
                  </span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <span aria-hidden="true" />
      <div className="col-x" aria-hidden="true">
        {rows.map((r, i) => (
          <span key={r.day}>{(last - i) % labelEvery === 0 ? formatDay(r.day) : ''}</span>
        ))}
      </div>
    </div>
  );
}
