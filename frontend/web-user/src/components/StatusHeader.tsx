import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ProtectionStatus } from '../api';
import { formatTime, humanize } from '../format';

const POLL_MS = 15000;

export default function StatusHeader() {
  const [status, setStatus] = useState<ProtectionStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getStatus()
        .then((s) => {
          if (cancelled) return;
          setStatus(s);
          setFailed(false);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const isActive = status?.protection_active;
  const hasPending = !!status?.pending_alert;
  const hasActive = !!status?.active_alert_id;

  // Pick dot state: alert > pending > active protection > off
  const dotClass = hasActive || hasPending ? 'alert' : isActive ? 'ok' : '';

  return (
    <div
      className="status-strip"
      role="status"
      aria-live="polite"
      aria-atomic="false"
      style={{ marginBottom: '1.5rem' }}
    >
      {!status ? (
        <span style={{ color: 'var(--text-3)', fontSize: '0.8rem' }}>
          {failed ? 'Protection status unavailable.' : 'Checking status…'}
        </span>
      ) : (
        <>
          <span className="status-chip">
            <span className={`status-dot ${dotClass}`} aria-hidden="true" />
            <span style={{ color: 'var(--text-1)', fontWeight: 600 }}>
              {isActive ? 'Protection on' : 'Protection off'}
            </span>
            {isActive && status.protection_started_at && (
              <span style={{ color: 'var(--text-3)' }}>
                since {formatTime(status.protection_started_at)}
              </span>
            )}
            {!isActive && (
              <span style={{ color: 'var(--text-3)' }}>Start a session from the app</span>
            )}
          </span>

          <span style={{ color: 'var(--border-2)', userSelect: 'none' }} aria-hidden="true">·</span>

          <span className="status-chip" style={{ color: 'var(--text-3)' }}>
            Sensitivity: {humanize(status.sensitivity_level)}
          </span>

          {hasPending && (
            <>
              <span style={{ color: 'var(--border-2)', userSelect: 'none' }} aria-hidden="true">·</span>
              <span className="status-chip" style={{ color: 'var(--warn)', fontWeight: 600 }}>
                <span className="status-dot warn" aria-hidden="true" />
                Alert countdown — sends at {formatTime(status.pending_alert!.dispatch_at, true)}
              </span>
            </>
          )}

          {hasActive && (
            <>
              <span style={{ color: 'var(--border-2)', userSelect: 'none' }} aria-hidden="true">·</span>
              <span className="status-chip" style={{ color: 'var(--danger)', fontWeight: 600 }}>
                <span className="status-dot alert" aria-hidden="true" />
                Alert active —{' '}
                <Link
                  to={`/alerts/${encodeURIComponent(status.active_alert_id!)}`}
                  style={{ color: 'var(--danger)', textDecoration: 'underline', textUnderlineOffset: '3px' }}
                >
                  View
                </Link>
              </span>
            </>
          )}
        </>
      )}
    </div>
  );
}
