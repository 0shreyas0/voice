import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, type HealthReport } from '../api';
import { formatDateTime, humanize } from '../format';
import { HealthBadge } from './Badges';

const POLL_MS = 10000;

const COMPONENT_LABELS: Record<string, string> = {
  postgres: 'Admin Postgres',
  redis: 'Admin Redis',
  queue: 'Alert queue',
  twilio: 'Twilio SMS',
  push: 'Push notifications',
};

export function componentLabel(name: string): string {
  return COMPONENT_LABELS[name] ?? humanize(name);
}

/** Polls GET /health. `compact` renders a one-line strip for the dashboard. */
export default function HealthPanel({ compact = false }: { compact?: boolean }) {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const r = await api.health();
        if (cancelled) return;
        setReport(r);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) timer = window.setTimeout(load, POLL_MS);
      }
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const components = report ? Object.entries(report.components ?? {}) : [];

  if (compact) {
    return (
      <section className="health-strip card" aria-label="System health">
        <span className="health-strip-title">System health</span>
        {error && !report && <span className="muted">Unavailable: {error}</span>}
        {!error && !report && <span className="muted">Checking…</span>}
        {report && <HealthBadge status={report.status} />}
        {components.map(([name, c]) => (
          <span key={name} className="health-chip">
            <span className="muted">{componentLabel(name)}</span> <HealthBadge status={c.status} />
          </span>
        ))}
        <Link to="/health" className="health-strip-link">
          Details
        </Link>
      </section>
    );
  }

  return (
    <>
      {error && (
        <div className="notice notice-error" role="alert">
          Couldn't read health: {error}
        </div>
      )}
      {!report && !error && <p className="muted">Checking…</p>}
      {report && (
        <>
          <section className="card health-overall">
            <span className="muted">Overall</span>
            <HealthBadge status={report.status} />
          </section>
          <div className="health-grid">
            {components.map(([name, c]) => (
              <section key={name} className="card health-card" aria-labelledby={`health-${name}`}>
                <div className="health-card-head">
                  <h2 id={`health-${name}`}>{componentLabel(name)}</h2>
                  <HealthBadge status={c.status} />
                </div>
                {c.detail && <p className="muted health-detail">{c.detail}</p>}
                <p className="hint">Checked {formatDateTime(c.checked_at)}</p>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
