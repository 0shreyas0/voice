'use client';

import { useEffect, useState } from 'react';
import { actionError, api, errorMessage, hasRole, type DailyRollup } from '../../../api';
import { useAuth } from '../../../auth';
import DailyChart from '../../../components/DailyChart';
import { formatLongDay, formatSeconds, toNumber } from '../../../format';

const RANGES = [7, 30, 90];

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
  const sum = (key: 'total_alerts' | 'alerts_cancelled' | 'alerts_confirmed' | 'alerts_escalated') =>
    ascending.reduce((acc, r) => acc + (r[key] ?? 0), 0);

  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Analytics</h1>
          <p className="lede">
            Daily figures from the analytics rollup (recomputed on a schedule; test alerts excluded).
          </p>
        </div>
      </div>

      <div className="filter-row">
        <div className="field field-inline-label">
          <label htmlFor="range">Range</label>
          <select id="range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {RANGES.map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </select>
        </div>
        {canRun && (
          <button type="button" className="secondary" onClick={runRollup} disabled={running}>
            {running ? 'Running…' : 'Run rollup now'}
          </button>
        )}
      </div>

      {runMsg && (
        <div className={`notice ${runMsg.ok ? 'notice-success' : 'notice-error'}`} role={runMsg.ok ? 'status' : 'alert'}>
          {runMsg.text}
        </div>
      )}
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      {!rows && !error && <p className="muted">Loading…</p>}

      {rows && (
        <div className={loading ? 'is-refreshing' : undefined}>
          <div className="tiles kpis">
            <div className="tile">
              <span className="tile-label">Total alerts</span>
              <span className="tile-value">{sum('total_alerts').toLocaleString()}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Cancelled</span>
              <span className="tile-value">{sum('alerts_cancelled').toLocaleString()}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Confirmed</span>
              <span className="tile-value">{sum('alerts_confirmed').toLocaleString()}</span>
            </div>
            <div className="tile">
              <span className="tile-label">Escalated</span>
              <span className="tile-value">{sum('alerts_escalated').toLocaleString()}</span>
            </div>
          </div>

          <section className="card" aria-labelledby="chart-title">
            <h2 id="chart-title">Alerts per day</h2>
            {ascending.length === 0 ? (
              <p className="muted">
                No rollup rows in this range yet.{canRun ? ' Run the rollup to compute today’s figures.' : ''}
              </p>
            ) : (
              <DailyChart rows={ascending} />
            )}
          </section>

          {newestFirst.length > 0 && (
            <section className="card" aria-labelledby="table-title">
              <h2 id="table-title">Daily breakdown</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Day</th>
                      <th scope="col" className="num">
                        Total
                      </th>
                      <th scope="col" className="num">
                        Cancelled
                      </th>
                      <th scope="col" className="num">
                        Confirmed
                      </th>
                      <th scope="col" className="num">
                        Escalated
                      </th>
                      <th scope="col" className="num">
                        Avg resolution
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {newestFirst.map((r) => (
                      <tr key={r.day}>
                        <th scope="row">{formatLongDay(r.day)}</th>
                        <td className="num">{r.total_alerts ?? 0}</td>
                        <td className="num">{r.alerts_cancelled ?? 0}</td>
                        <td className="num">{r.alerts_confirmed ?? 0}</td>
                        <td className="num">{r.alerts_escalated ?? 0}</td>
                        <td className="num">{formatSeconds(toNumber(r.avg_resolution_seconds))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
