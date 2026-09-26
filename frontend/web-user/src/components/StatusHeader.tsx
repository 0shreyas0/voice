import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ProtectionStatus } from '../api';
import { formatTime, humanize } from '../format';

const POLL_MS = 15000;

/** Small protection-status strip driven by GET /api/status. */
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

  return (
    <div className="status-bar" role="status">
      <div className="status-bar-inner">
        {!status ? (
          <span className="muted">
            {failed ? 'Protection status is unavailable right now.' : 'Checking protection status…'}
          </span>
        ) : (
          <>
            <span className="status-item">
              <span className={`dot ${status.protection_active ? 'dot-good' : 'dot-idle'}`} aria-hidden="true" />
              <strong>{status.protection_active ? 'Protection is on' : 'Protection is off'}</strong>
              <span className="muted">
                {status.protection_active
                  ? status.protection_started_at
                    ? `since ${formatTime(status.protection_started_at)}`
                    : ''
                  : 'Start a protected session from the mobile app.'}
              </span>
            </span>
            <span className="status-item muted">Sensitivity: {humanize(status.sensitivity_level)}</span>
            {status.pending_alert && (
              <span className="status-item status-attention">
                <span className="dot dot-warning" aria-hidden="true" />
                An alert is counting down and will be sent at {formatTime(status.pending_alert.dispatch_at, true)}{' '}
                unless it is cancelled from your phone.
              </span>
            )}
            {status.active_alert_id && (
              <span className="status-item status-attention">
                <span className="dot dot-warning" aria-hidden="true" />
                An alert is active.{' '}
                <Link to={`/alerts/${encodeURIComponent(status.active_alert_id)}`}>View details</Link>
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
