'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError, errorMessage, hasRole, ROLE_LABELS, type AuditEntry } from '../../../api';
import { useAuth } from '../../../auth';
import { formatDateTime, formatDetails, humanize, shortId } from '../../../format';

const TARGET_TYPES = ['admin_alert_records', 'routing_rules', 'analytics_daily_rollup', 'admin_accounts'];
const LIMITS = [50, 100, 250];

interface Filters {
  target_type: string;
  target_id: string;
  limit: number;
}

export default function AuditPage() {
  const { session } = useAuth();
  const role = session?.admin.role;
  const allowed = hasRole(role, 'admin');

  const [draft, setDraft] = useState<Filters>({ target_type: '', target_id: '', limit: 100 });
  const [filters, setFilters] = useState<Filters>(draft);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    setLoading(true);
    api
      .audit({ limit: filters.limit, target_type: filters.target_type.trim(), target_id: filters.target_id.trim() })
      .then((rows) => {
        if (cancelled) return;
        setEntries(rows);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError && err.status === 403
            ? `The audit log needs the Admin role. ${err.message}`
            : errorMessage(err),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters, allowed]);

  function apply(e: FormEvent) {
    e.preventDefault();
    setFilters({ ...draft });
  }

  if (!allowed) {
    return (
      <>
        <h1>Audit log</h1>
        <div className="notice" role="status">
          The audit log is available to admins. You’re signed in as {role ? ROLE_LABELS[role] : 'unknown'}.
        </div>
      </>
    );
  }

  return (
    <>
      <h1>Audit log</h1>
      <p className="lede">Every admin, operator and automated (system) action, newest first.</p>

      <form className="filter-row" onSubmit={apply}>
        <div className="field">
          <label htmlFor="target-type">Target type</label>
          <input
            id="target-type"
            list="target-types"
            value={draft.target_type}
            onChange={(e) => setDraft({ ...draft, target_type: e.target.value })}
            placeholder="Any"
          />
          <datalist id="target-types">
            {TARGET_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
        <div className="field">
          <label htmlFor="target-id">Target ID</label>
          <input
            id="target-id"
            className="mono"
            value={draft.target_id}
            onChange={(e) => setDraft({ ...draft, target_id: e.target.value })}
            placeholder="Any (full UUID)"
          />
        </div>
        <div className="field">
          <label htmlFor="limit">Show</label>
          <select id="limit" value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: Number(e.target.value) })}>
            {LIMITS.map((l) => (
              <option key={l} value={l}>
                {l} entries
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="secondary">
          Apply
        </button>
      </form>

      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      {!entries && !error && <p className="muted">Loading…</p>}

      {entries && (
        <section className={`card${loading ? ' is-refreshing' : ''}`} aria-label="Audit entries">
          {entries.length === 0 ? (
            <p className="muted">No audit entries match these filters.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Target</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{formatDateTime(e.occurred_at)}</td>
                      <td>{e.actor_email ?? <span className="mono">{shortId(e.actor_id)}</span>}</td>
                      <td>{humanize(e.action)}</td>
                      <td className="nowrap">
                        <span className="muted">{e.target_type}</span>{' '}
                        {e.target_id &&
                          (e.target_type === 'admin_alert_records' ? (
                            <Link href={`/alerts/${encodeURIComponent(e.target_id)}`} className="mono" title={e.target_id}>
                              {shortId(e.target_id)}
                            </Link>
                          ) : (
                            <span className="mono" title={e.target_id}>
                              {shortId(e.target_id)}
                            </span>
                          ))}
                      </td>
                      <td className="details-cell">
                        <code>{formatDetails(e.details)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
