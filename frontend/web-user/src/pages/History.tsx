import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, type Alert } from '../api';
import { ResolutionBadge, TestBadge } from '../components/Badges';
import { formatDateTime, truncate } from '../format';

const PAGE_SIZE = 10;

function AlertRow({ alert: a }: { alert: Alert }) {
  return (
    <li>
      <Link to={`/alerts/${encodeURIComponent(a.id)}`} className="alert-item">
        <div className="alert-meta">
          <span className="alert-meta-date">{formatDateTime(a.triggered_at)}</span>
          <ResolutionBadge resolution={a.resolution} />
          {a.is_test && <TestBadge />}
        </div>
        <p className={`alert-summary${a.summary_text ? '' : ' empty'}`}>
          {a.summary_text ? truncate(a.summary_text, 180) : 'No summary available — open to see the details.'}
        </p>
      </Link>
    </li>
  );
}

export default function HistoryPage() {
  const [items, setItems] = useState<Alert[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listAlerts({ limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.next_before);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => { cancelled = true; };
  }, []);

  async function loadOlder() {
    if (!cursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.listAlerts({ limit: PAGE_SIZE, before: cursor });
      setItems((prev) => {
        const seen = new Set((prev ?? []).map((a) => a.id));
        return [...(prev ?? []), ...page.items.filter((a) => !seen.has(a.id))];
      });
      setCursor(page.next_before);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>Alert history</h1>
        <p>Every alert, newest first. Each entry includes a brief summary of what was detected.</p>
      </div>

      {error && (
        <div className="notice notice-error" role="alert">{error}</div>
      )}

      {!items && !error && (
        <div style={{ color: 'var(--text-3)', fontSize: '0.9rem' }}>Loading…</div>
      )}

      {items && items.length === 0 && (
        <div className="card empty-state">
          <h2>No alerts yet</h2>
          <p>
            If an alert is ever triggered, it will appear here with a summary, who was notified,
            and what was detected.
          </p>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <ul className="alert-list">
            {items.map((a) => <AlertRow key={a.id} alert={a} />)}
          </ul>

          <div className="list-foot" style={{ marginTop: '1.25rem' }}>
            {cursor ? (
              <button type="button" className="secondary" onClick={loadOlder} disabled={loadingMore}>
                {loadingMore ? 'Loading…' : 'Load older alerts'}
              </button>
            ) : (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-3)' }}>All alerts shown.</p>
            )}
          </div>
        </>
      )}
    </>
  );
}
