import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, errorMessage, type AlertDetail } from '../api';
import { DeliveryBadge, ResolutionBadge, TestBadge } from '../components/Badges';
import ConfidenceChart from '../components/ConfidenceChart';
import {
  CHANNEL_LABELS,
  formatDateTime,
  formatDuration,
  mapsLink,
  RESOLUTION_LABELS,
  resolutionMethodLabel,
} from '../format';

export default function AlertDetailPage() {
  const { id = '' } = useParams();
  const [alert, setAlert] = useState<AlertDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setAlert(null);
    setError(null);
    api
      .getAlert(id)
      .then((a) => {
        if (!cancelled) setAlert(a);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError && err.status === 404 ? 'This alert could not be found.' : errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const back = (
    <Link to="/alerts" className="back-link">
      ← All alerts
    </Link>
  );

  if (error) {
    return (
      <>
        {back}
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      </>
    );
  }
  if (!alert) {
    return (
      <>
        {back}
        <p className="muted">Loading…</p>
      </>
    );
  }

  const link = mapsLink(alert.location_lat, alert.location_lng);
  const duration = alert.resolved_at ? formatDuration(alert.triggered_at, alert.resolved_at) : null;

  return (
    <article>
      {back}
      <header className="page-head">
        <h1>Alert on {formatDateTime(alert.triggered_at)}</h1>
        <span className="page-head-badges">
          <ResolutionBadge resolution={alert.resolution} />
          {alert.is_test && <TestBadge />}
        </span>
      </header>

      <div className="detail-grid">
        <section className="card summary-card" aria-labelledby="summary-title">
          <h2 id="summary-title" className="eyebrow">
            Summary
          </h2>
          {alert.summary_text ? (
            <p className="summary-text">{alert.summary_text}</p>
          ) : (
            <p className="muted">
              A written summary isn’t available for this alert yet. The details on this page show what was recorded.
            </p>
          )}
          <dl className="facts">
            <div>
              <dt>Triggered</dt>
              <dd>{formatDateTime(alert.triggered_at)}</dd>
            </div>
            <div>
              <dt>Resolved</dt>
              <dd>
                {alert.resolved_at ? (
                  <>
                    {formatDateTime(alert.resolved_at)}
                    {duration && <span className="muted"> · {duration} later</span>}
                  </>
                ) : (
                  <span className="muted">Not resolved yet</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Outcome</dt>
              <dd>{alert.resolution ? RESOLUTION_LABELS[alert.resolution] ?? alert.resolution : 'Open'}</dd>
            </div>
            {alert.resolution_method && (
              <div>
                <dt>Resolved by</dt>
                <dd>{resolutionMethodLabel(alert.resolution_method)}</dd>
              </div>
            )}
            <div>
              <dt>Location</dt>
              <dd>
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer">
                    Open in Google Maps<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="muted">Location unavailable</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        <ConfidenceChart breakdown={alert.confidence_breakdown} />
      </div>

      <section className="card" aria-labelledby="dispatch-title">
        <h2 id="dispatch-title">Who was notified</h2>
        {alert.dispatches.length === 0 ? (
          <p className="muted">No one was contacted for this alert.</p>
        ) : (
          <div className="table-wrap">
            <table className="dispatch-table">
              <thead>
                <tr>
                  <th scope="col">Contact</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Message</th>
                  <th scope="col">Delivery</th>
                  <th scope="col">Sent</th>
                </tr>
              </thead>
              <tbody>
                {alert.dispatches.map((d) => (
                  <tr key={d.id}>
                    <td>{d.contact_name ?? <span className="muted">Removed contact</span>}</td>
                    <td>{d.sent_via ? CHANNEL_LABELS[d.sent_via] ?? d.sent_via : '—'}</td>
                    <td className="message-cell">
                      {d.used_fallback_template ? (
                        <span className="badge" title="The standard pre-written alert message was sent.">
                          Fallback template
                        </span>
                      ) : (
                        <span className="badge" title="A message worded for this contact was sent.">
                          Personalised
                        </span>
                      )}
                      <details>
                        <summary>Show message</summary>
                        <p className="message-text">{d.message_sent}</p>
                      </details>
                      {d.contact_reply && (
                        <p className="reply">
                          <span className="muted">Reply:</span> {d.contact_reply}
                        </p>
                      )}
                    </td>
                    <td>
                      <DeliveryBadge status={d.delivery_status} />
                    </td>
                    <td className="nowrap">{formatDateTime(d.sent_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </article>
  );
}
