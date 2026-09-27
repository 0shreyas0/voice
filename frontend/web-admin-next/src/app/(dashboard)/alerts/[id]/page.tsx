'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  actionError,
  api,
  ApiError,
  errorMessage,
  hasRole,
  ROLE_LABELS,
  type AdminAlertDetail,
  type AlertStatus,
  type Operator,
} from '../../../../api';
import { useAuth } from '../../../../auth';
import { SeverityBadge, StatusBadge, TestBadge } from '../../../../components/Badges';
import {
  formatDateTime,
  formatDetails,
  formatSeconds,
  humanize,
  mapsLink,
  RESOLUTION_LABELS,
  STATUS_LABELS,
} from '../../../../format';

// Mirrors the transition table in CONTRACTS.md §6 to offer only sensible options; the backend still validates.
// "assigned" is omitted: assignment needs an operator and goes through PATCH /assign.
const NEXT_STATUSES: Record<AlertStatus, AlertStatus[]> = {
  new: ['acknowledged', 'escalated', 'closed'],
  assigned: ['acknowledged', 'escalated', 'closed'],
  acknowledged: ['escalated', 'closed'],
  escalated: ['acknowledged', 'closed'],
  closed: [],
};
const ACKNOWLEDGEABLE: AlertStatus[] = ['new', 'assigned', 'escalated'];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export default function AlertDetailPage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';
  const { session } = useAuth();
  const role = session?.admin.role;
  const isAdmin = hasRole(role, 'admin');

  const [alert, setAlert] = useState<AdminAlertDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [nextStatus, setNextStatus] = useState<AlertStatus | ''>('');
  const [operators, setOperators] = useState<Operator[]>([]);
  const [operatorId, setOperatorId] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    api
      .listOperators()
      .then(setOperators)
      .catch(() => setOperators([]));
  }, [isAdmin]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const a = await api.getAlert(id);
      setAlert(a);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError && err.status === 404 ? 'Alert not found.' : errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    setAlert(null);
    setActionMsg(null);
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setActionMsg(null);
    try {
      await action();
      setActionMsg({ ok: true, text: success });
      setNextStatus('');
      setOperatorId('');
      await load();
    } catch (err) {
      setActionMsg({ ok: false, text: actionError(err, role) });
    } finally {
      setBusy(false);
    }
  }

  function onStatus(e: FormEvent) {
    e.preventDefault();
    if (!nextStatus) return;
    const target = nextStatus;
    run(() => api.setStatus(id, target), `Status changed to ${STATUS_LABELS[target]}.`);
  }

  function onAssign(e: FormEvent) {
    e.preventDefault();
    const op = operators.find((o) => o.id === operatorId);
    if (!op) return;
    run(() => api.assign(id, op.id), `Assigned to ${op.email}.`);
  }

  const back = (
    <Link href="/" className="back-link">
      ← Active alerts
    </Link>
  );

  if (loadError) {
    return (
      <>
        {back}
        <div className="notice notice-error" role="alert">
          {loadError}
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

  const b = alert.confidence_breakdown ?? {};
  const link = mapsLink(alert.location_lat, alert.location_lng);
  const next = NEXT_STATUSES[alert.status] ?? [];
  const indicators = Array.isArray(b.indicators) ? b.indicators.filter((s): s is string => typeof s === 'string') : [];

  return (
    <article>
      {back}
      <header className="page-head">
        <h1>Alert {alert.id.slice(0, 8)}</h1>
        <span className="badge-row">
          <SeverityBadge severity={alert.severity} />
          <StatusBadge status={alert.status} />
          {alert.is_test && <TestBadge />}
        </span>
      </header>

      <div className="detail-grid">
        <section className="card" aria-labelledby="record-title">
          <h2 id="record-title">Record</h2>
          <dl className="facts">
            <div>
              <dt>Triggered</dt>
              <dd>{formatDateTime(alert.triggered_at)}</dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd>{formatDateTime(alert.received_at)}</dd>
            </div>
            <div>
              <dt>Assigned to</dt>
              <dd>{alert.assigned_operator_email ?? <span className="muted">Unassigned</span>}</dd>
            </div>
            <div>
              <dt>User outcome</dt>
              <dd>
                {alert.resolution ? (
                  <>
                    {RESOLUTION_LABELS[alert.resolution] ?? alert.resolution}
                    <span className="muted"> · {formatDateTime(alert.resolved_at)}</span>
                  </>
                ) : (
                  <span className="muted">Not resolved on the user side</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer">
                    {alert.location_lat}, {alert.location_lng}
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="muted">Unavailable</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Source event</dt>
              <dd className="mono">{alert.source_alert_event_id}</dd>
            </div>
            <div>
              <dt>User</dt>
              <dd className="mono">{alert.user_id}</dd>
            </div>
          </dl>
        </section>

        <section className="card" aria-labelledby="signals-title">
          <h2 id="signals-title">Signals</h2>
          <dl className="facts">
            <div>
              <dt>Code word</dt>
              <dd>{b.codeword_used === true ? 'Used' : b.codeword_used === false ? 'Not used' : '—'}</dd>
            </div>
            <div>
              <dt>Vocal stress</dt>
              <dd>{isNum(b.stress) ? `${Math.round(b.stress * 100)}%` : '—'}</dd>
            </div>
            <div>
              <dt>Breathing</dt>
              <dd>{isNum(b.breathing) ? `${Math.round(b.breathing * 100)}% irregular` : '—'}</dd>
            </div>
            <div>
              <dt>Silence</dt>
              <dd>{isNum(b.silence_seconds) ? formatSeconds(b.silence_seconds) : '—'}</dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd>
                {isNum(b.score) ? b.score.toFixed(2) : '—'}
                {isNum(b.threshold) && <span className="muted"> (threshold {b.threshold.toFixed(2)})</span>}
              </dd>
            </div>
            {indicators.length > 0 && (
              <div>
                <dt>Indicators</dt>
                <dd>{indicators.map(humanize).join(', ')}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      <section className="card" aria-labelledby="actions-title">
        <h2 id="actions-title">Actions</h2>
        <div className="action-row">
          {ACKNOWLEDGEABLE.includes(alert.status) ? (
            <button type="button" disabled={busy} onClick={() => run(() => api.acknowledge(id), 'Alert acknowledged.')}>
              Acknowledge
            </button>
          ) : (
            <span className="muted">
              {alert.status === 'closed' ? 'This alert is closed.' : 'Already acknowledged.'}
            </span>
          )}

          {isAdmin ? (
            next.length > 0 && (
              <form className="inline-form" onSubmit={onStatus}>
                <div className="field">
                  <label htmlFor="next-status">Change status</label>
                  <select
                    id="next-status"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as AlertStatus | '')}
                  >
                    <option value="">Choose…</option>
                    {next.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="secondary" disabled={busy || !nextStatus}>
                  Update status
                </button>
              </form>
            )
          ) : null}

          {isAdmin && alert.status !== 'closed' && (
            <form className="inline-form" onSubmit={onAssign}>
              <div className="field">
                <label htmlFor="assign-operator">Assign to</label>
                <select id="assign-operator" value={operatorId} onChange={(e) => setOperatorId(e.target.value)}>
                  <option value="">Choose operator…</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.email} ({o.active_assignments} active)
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="secondary" disabled={busy || !operatorId}>
                Assign
              </button>
            </form>
          )}

          {!isAdmin && (
            <span className="hint">
              Status changes and assignment need the Admin role (you’re signed in as {role ? ROLE_LABELS[role] : 'unknown'}).
            </span>
          )}
        </div>
        {actionMsg && (
          <div className={`notice ${actionMsg.ok ? 'notice-success' : 'notice-error'}`} role={actionMsg.ok ? 'status' : 'alert'}>
            {actionMsg.text}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="audit-title">
        <h2 id="audit-title">Audit trail</h2>
        {alert.audit.length === 0 ? (
          <p className="muted">No actions recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Action</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {alert.audit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="nowrap">{formatDateTime(entry.occurred_at)}</td>
                    <td>{entry.actor_email ?? <span className="mono">{entry.actor_id}</span>}</td>
                    <td>{humanize(entry.action)}</td>
                    <td className="details-cell">
                      <code>{formatDetails(entry.details)}</code>
                    </td>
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
