'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, errorMessage, type AdminAlert } from '../../api';
import { SeverityBadge, StatusBadge, TestBadge } from '../../components/Badges';
import HealthPanel from '../../components/HealthPanel';
import { formatDateTime, formatRelative, mapsLink, signalSummary } from '../../format';

const POLL_MS = 5000;

export default function DashboardPage() {
  const router = useRouter();
  const [alerts, setAlerts] = useState<AdminAlert[] | null>(null);
  const [showTest, setShowTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      setRefreshing(true);
      try {
        // Max page size: closed alerts are filtered client-side, so a small page could hide older open ones.
        const rows = await api.listAlerts({ include_test: showTest, limit: 500 });
        if (cancelled) return;
        setAlerts(rows);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) {
          setRefreshing(false);
          timer = window.setTimeout(load, POLL_MS);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showTest]);

  const active = (alerts ?? []).filter((a) => a.status !== 'closed');
  const awaiting = active.filter((a) => a.status === 'new' || a.status === 'assigned').length;
  const escalated = active.filter((a) => a.status === 'escalated').length;

  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Active alerts</h1>
          <p className="lede">Every alert that isn’t closed, newest first. Refreshes every 5 seconds.</p>
        </div>
        <p className="muted refresh-note" aria-live="off">
          {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Loading…'}
        </p>
      </div>

      <HealthPanel compact />

      <div className="filter-row">
        <label className="checkbox">
          <input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} />
          Show test alerts
        </label>
      </div>

      {error && (
        <div className="notice notice-error" role="alert">
          Couldn't refresh alerts: {error}
        </div>
      )}

      {alerts && (
        <div className="tiles kpis" aria-label="Summary">
          <div className="tile">
            <span className="tile-label">Active</span>
            <span className="tile-value">{active.length}</span>
          </div>
          <div className="tile">
            <span className="tile-label">Awaiting acknowledgement</span>
            <span className="tile-value">{awaiting}</span>
          </div>
          <div className="tile">
            <span className="tile-label">Escalated</span>
            <span className="tile-value">{escalated}</span>
          </div>
        </div>
      )}

      <section className={`card${refreshing && alerts ? ' is-refreshing' : ''}`} aria-labelledby="active-title">
        <h2 id="active-title" className="visually-hidden">
          Active alert list
        </h2>
        {!alerts && !error && <p className="muted">Loading…</p>}
        {alerts && active.length === 0 && <p className="muted">No active alerts. All clear.</p>}
        {active.length > 0 && (
          <div className="table-wrap">
            <table className="clickable">
              <thead>
                <tr>
                  <th scope="col">Severity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Triggered</th>
                  <th scope="col">Signals</th>
                  <th scope="col">Assigned to</th>
                  <th scope="col">Location</th>
                </tr>
              </thead>
              <tbody>
                {active.map((a) => {
                  const link = mapsLink(a.location_lat, a.location_lng);
                  return (
                    <tr key={a.id} onClick={() => router.push(`/alerts/${encodeURIComponent(a.id)}`)}>
                      <td>
                        <SeverityBadge severity={a.severity} />
                      </td>
                      <td>
                        <span className="badge-row">
                          <StatusBadge status={a.status} />
                          {a.is_test && <TestBadge />}
                        </span>
                      </td>
                      <td>
                        <Link href={`/alerts/${encodeURIComponent(a.id)}`} onClick={(e) => e.stopPropagation()}>
                          {formatRelative(a.triggered_at)}
                        </Link>
                        <div className="hint">{formatDateTime(a.triggered_at)}</div>
                      </td>
                      <td>{signalSummary(a.confidence_breakdown)}</td>
                      <td>{a.assigned_operator_email ?? <span className="muted">Unassigned</span>}</td>
                      <td>
                        {link ? (
                          <a href={link} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                            Map<span className="visually-hidden"> (opens in a new tab)</span>
                          </a>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
