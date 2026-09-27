'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, ApiError, errorMessage, type AlertDetail } from '../../../../api';
import { DeliveryBadge, ResolutionBadge, TestBadge } from '../../../../components/Badges';
import ConfidenceChart from '../../../../components/ConfidenceChart';
import {
  CHANNEL_LABELS,
  formatDateTime,
  formatDuration,
  mapsLink,
  RESOLUTION_LABELS,
  resolutionMethodLabel,
} from '../../../../format';

export default function AlertDetailPage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';
  const [alert, setAlert] = useState<AlertDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedMsgs, setExpandedMsgs] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setAlert(null);
    setError(null);
    api
      .getAlert(id)
      .then((a) => { if (!cancelled) setAlert(a); })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError && err.status === 404 ? 'This alert could not be found.' : errorMessage(err));
      });
    return () => { cancelled = true; };
  }, [id]);

  function toggleMsg(dispatchId: string) {
    setExpandedMsgs((prev) => {
      const next = new Set(prev);
      next.has(dispatchId) ? next.delete(dispatchId) : next.add(dispatchId);
      return next;
    });
  }

  const back = (
    <Link href="/alerts" className="back-link">
      ← All alerts
    </Link>
  );

  if (error) {
    return (
      <>
        {back}
        <div className="notice notice-error" role="alert">{error}</div>
      </>
    );
  }

  if (!alert) {
    return (
      <>
        {back}
        <div style={{ color: 'var(--text-3)', fontSize: '0.9rem' }}>Loading…</div>
      </>
    );
  }

  const link = mapsLink(alert.location_lat, alert.location_lng);
  const duration = alert.resolved_at ? formatDuration(alert.triggered_at, alert.resolved_at) : null;

  return (
    <article>
      {back}

      <div className="alert-detail-header">
        <h1>Alert — {formatDateTime(alert.triggered_at)}</h1>
        <div className="row" style={{ gap: '0.4rem' }}>
          <ResolutionBadge resolution={alert.resolution} />
          {alert.is_test && <TestBadge />}
        </div>
      </div>

      <div className="detail-grid" style={{ marginBottom: '0.875rem' }}>
        {/* Summary + facts */}
        <section className="card" aria-labelledby="summary-title">
          <span className="eyebrow" id="summary-title">What happened</span>

          {alert.summary_text ? (
            <p className="summary-text">{alert.summary_text}</p>
          ) : (
            <p style={{ color: 'var(--text-3)', fontSize: '0.9rem', margin: '0.375rem 0 0.875rem' }}>
              A written summary isn't available for this alert yet.
            </p>
          )}

          <dl className="facts">
            <div className="fact">
              <dt>Triggered</dt>
              <dd>{formatDateTime(alert.triggered_at)}</dd>
            </div>
            <div className="fact">
              <dt>Resolved</dt>
              <dd>
                {alert.resolved_at ? (
                  <>
                    {formatDateTime(alert.resolved_at)}
                    {duration && (
                      <span style={{ color: 'var(--text-3)', marginLeft: '0.4rem', fontSize: '0.85em' }}>
                        · {duration} later
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--text-3)' }}>Not resolved yet</span>
                )}
              </dd>
            </div>
            <div className="fact">
              <dt>Outcome</dt>
              <dd>{alert.resolution ? (RESOLUTION_LABELS[alert.resolution] ?? alert.resolution) : 'Open'}</dd>
            </div>
            {alert.resolution_method && (
              <div className="fact">
                <dt>Resolved by</dt>
                <dd>{resolutionMethodLabel(alert.resolution_method)}</dd>
              </div>
            )}
            <div className="fact">
              <dt>Location</dt>
              <dd>
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer">
                    Open in Maps<span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span style={{ color: 'var(--text-3)' }}>Not available</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Signal confidence chart */}
        <ConfidenceChart breakdown={alert.confidence_breakdown} />
      </div>

      {/* Who was notified */}
      <section className="card" aria-labelledby="dispatch-title">
        <h2 id="dispatch-title" style={{ marginBottom: '0.875rem' }}>Who was notified</h2>
        {alert.dispatches.length === 0 ? (
          <p style={{ color: 'var(--text-3)', fontSize: '0.9rem' }}>No one was contacted for this alert.</p>
        ) : (
          <div className="table-wrap">
            <table>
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
                    <td style={{ fontWeight: 500 }}>
                      {d.contact_name ?? <span style={{ color: 'var(--text-3)' }}>Removed contact</span>}
                    </td>
                    <td>{d.sent_via ? (CHANNEL_LABELS[d.sent_via] ?? d.sent_via) : '—'}</td>
                    <td>
                      <span
                        className={`badge ${d.used_fallback_template ? 'badge-neutral' : 'badge-ok'}`}
                        title={d.used_fallback_template ? 'Standard pre-written message sent.' : 'Personalised message drafted by AI for this contact.'}
                      >
                        {d.used_fallback_template ? 'Template' : 'Personalised'}
                      </span>
                      <button
                        type="button"
                        className="link-btn"
                        style={{ display: 'block', fontSize: '0.78rem', marginTop: '0.25rem' }}
                        onClick={() => toggleMsg(d.id)}
                      >
                        {expandedMsgs.has(d.id) ? 'Hide message' : 'Show message'}
                      </button>
                      {expandedMsgs.has(d.id) && (
                        <pre className="message-body">{d.message_sent}</pre>
                      )}
                      {d.contact_reply && (
                        <p style={{ fontSize: '0.82rem', marginTop: '0.4rem', color: 'var(--text-2)' }}>
                          <span style={{ color: 'var(--text-3)' }}>Reply: </span>{d.contact_reply}
                        </p>
                      )}
                    </td>
                    <td><DeliveryBadge status={d.delivery_status} /></td>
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
