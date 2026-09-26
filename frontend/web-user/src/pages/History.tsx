import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, type Alert } from '../api';
import { ResolutionBadge, TestBadge } from '../components/Badges';
import { formatDateTime, truncate } from '../format';

const PAGE_SIZE = 10;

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
    return () => {
      cancelled = true;
    };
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
      <h1>Alert history</h1>
      <p className="lede">Every alert, newest first, with a short factual summary of what happened.</p>

      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      {!items && !error && <p className="muted">Loading…</p>}

      {items && items.length === 0 && (
        <div className="card empty">
          <h2>No alerts yet</h2>
          <p className="muted">
            If an alert is ever triggered, it will appear here with a summary, who was notified, and what was detected.
          </p>
        </div>
      )}

      {items && items.length > 0 && (
        <ul className="alert-list">
          {items.map((a) => (
            <li key={a.id}>
              <Link to={`/alerts/${encodeURIComponent(a.id)}`} className="alert-item card">
                <span className="alert-item-head">
                  <span className="alert-item-date">{formatDateTime(a.triggered_at)}</span>
                  <ResolutionBadge resolution={a.resolution} />
                  {a.is_test && <TestBadge />}
                </span>
                <span className={`alert-item-summary${a.summary_text ? '' : ' muted'}`}>
                  {a.summary_text ? truncate(a.summary_text, 200) : 'No summary yet. Open to see the details.'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {items && items.length > 0 && (
        <div className="list-foot">
          {cursor ? (
            <button type="button" className="secondary" onClick={loadOlder} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load older alerts'}
            </button>
          ) : (
            <p className="muted">That’s everything.</p>
          )}
        </div>
      )}
    </>
  );
}
