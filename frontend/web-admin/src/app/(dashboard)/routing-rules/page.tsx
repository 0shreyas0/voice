'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { actionError, api, errorMessage, hasRole, type RoutingRule, type RoutingRuleInput, type RuleType } from '../../../api';
import { useAuth } from '../../../auth';
import { RULE_TYPE_LABELS } from '../../../format';

const RULE_TYPES = Object.keys(RULE_TYPE_LABELS) as RuleType[];

// Starting configs matching the backend's per-type validation (placeholders must be replaced).
const CONFIG_TEMPLATES: Record<RuleType, Record<string, unknown>> = {
  assign_available_operator: {},
  escalate_unacknowledged: { timeout_seconds: 120 },
  route_by_location: {
    regions: [{ name: 'Downtown', min_lat: 0, max_lat: 0, min_lng: 0, max_lng: 0, operator_id: '<operator uuid>' }],
  },
  route_by_severity: { min_severity: 'high', action: 'escalate' },
};

const pretty = (config: Record<string, unknown>) => JSON.stringify(config, null, 2);

function RuleForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: RoutingRuleInput;
  submitLabel: string;
  onSubmit: (rule: RoutingRuleInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { session } = useAuth();
  const [name, setName] = useState(initial.name);
  const [ruleType, setRuleType] = useState<RuleType>(initial.rule_type);
  const [priority, setPriority] = useState(String(initial.priority));
  const [active, setActive] = useState(initial.active);
  const [configText, setConfigText] = useState(pretty(initial.config));
  const [configTouched, setConfigTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function changeType(next: RuleType) {
    setRuleType(next);
    if (!configTouched) setConfigText(pretty(CONFIG_TEMPLATES[next]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let config: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(configText.trim() || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      config = parsed as Record<string, unknown>;
    } catch {
      setError('Config must be a JSON object, for example {"timeout_seconds": 120}.');
      return;
    }
    const pr = Number(priority);
    if (!Number.isInteger(pr)) {
      setError('Priority must be a whole number.');
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ name: name.trim(), rule_type: ruleType, config, priority: pr, active });
    } catch (err) {
      setError(actionError(err, session?.admin.role));
      setBusy(false);
    }
  }

  return (
    <form className="rule-form" onSubmit={submit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="rule-name">Name</label>
          <input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="rule-type">Type</label>
          <select id="rule-type" value={ruleType} onChange={(e) => changeType(e.target.value as RuleType)}>
            {RULE_TYPES.map((t) => (
              <option key={t} value={t}>
                {RULE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rule-priority">Priority</label>
          <input
            id="rule-priority"
            type="number"
            step={1}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            aria-describedby="rule-priority-hint"
          />
          <span id="rule-priority-hint" className="hint">
            Lower runs first.
          </span>
        </div>
        <label className="checkbox field-inline">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active
        </label>
      </div>
      <div className="field">
        <label htmlFor="rule-config">Config (JSON)</label>
        <textarea
          id="rule-config"
          rows={6}
          className="mono"
          value={configText}
          onChange={(e) => {
            setConfigText(e.target.value);
            setConfigTouched(true);
          }}
          spellCheck={false}
        />
      </div>
      {error && (
        <div className="notice notice-error" role="alert">
          {error}
        </div>
      )}
      <div className="action-row">
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function RoutingRulesPage() {
  const { session } = useAuth();
  const role = session?.admin.role;
  const canEdit = hasRole(role, 'admin');

  const [rules, setRules] = useState<RoutingRule[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    api
      .listRules()
      .then((rows) => {
        setRules(rows);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  useEffect(load, [load]);

  async function create(rule: RoutingRuleInput) {
    await api.createRule(rule);
    setEditing(null);
    setMessage({ ok: true, text: `Rule “${rule.name}” created.` });
    load();
  }

  async function update(id: string, rule: RoutingRuleInput) {
    await api.updateRule(id, rule);
    setEditing(null);
    setMessage({ ok: true, text: `Rule “${rule.name}” updated.` });
    load();
  }

  async function remove(rule: RoutingRule) {
    if (!window.confirm(`Delete the routing rule “${rule.name}”?`)) return;
    setMessage(null);
    try {
      await api.deleteRule(rule.id);
      setMessage({ ok: true, text: `Rule “${rule.name}” deleted.` });
      load();
    } catch (err) {
      setMessage({ ok: false, text: actionError(err, role) });
    }
  }

  return (
    <>
      <div className="page-title-row">
        <div>
          <h1>Routing rules</h1>
          <p className="lede">
            Active rules run in priority order when an alert arrives; the first match assigns or escalates it.
            {!canEdit && ' Editing requires the Admin role.'}
          </p>
        </div>
        {canEdit && editing !== 'new' && (
          <button
            type="button"
            onClick={() => {
              setEditing('new');
              setMessage(null);
            }}
          >
            New rule
          </button>
        )}
      </div>

      {message && (
        <div className={`notice ${message.ok ? 'notice-success' : 'notice-error'}`} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </div>
      )}

      {editing === 'new' && (
        <section className="card" aria-labelledby="new-rule-title">
          <h2 id="new-rule-title">New rule</h2>
          <RuleForm
            initial={{ name: '', rule_type: 'escalate_unacknowledged', config: CONFIG_TEMPLATES.escalate_unacknowledged, priority: 0, active: true }}
            submitLabel="Create rule"
            onSubmit={create}
            onCancel={() => setEditing(null)}
          />
        </section>
      )}

      {loadError && (
        <div className="notice notice-error" role="alert">
          {loadError}
        </div>
      )}
      {!rules && !loadError && <p className="muted">Loading…</p>}
      {rules && rules.length === 0 && <p className="muted card">No routing rules yet. Alerts stay unassigned until an operator picks them up.</p>}

      {rules?.map((rule) => (
        <section key={rule.id} className="card rule-card" aria-labelledby={`rule-${rule.id}`}>
          {editing === rule.id ? (
            <>
              <h2 id={`rule-${rule.id}`}>Edit “{rule.name}”</h2>
              <RuleForm
                initial={rule}
                submitLabel="Save changes"
                onSubmit={(r) => update(rule.id, r)}
                onCancel={() => setEditing(null)}
              />
            </>
          ) : (
            <>
              <div className="rule-head">
                <h2 id={`rule-${rule.id}`}>{rule.name}</h2>
                <span className="badge-row">
                  <span className="badge">Priority {rule.priority}</span>
                  <span className={`badge${rule.active ? '' : ' badge-muted'}`}>{rule.active ? 'Active' : 'Inactive'}</span>
                </span>
              </div>
              <p className="muted">{RULE_TYPE_LABELS[rule.rule_type] ?? rule.rule_type}</p>
              <pre className="config-block">
                <code>{pretty(rule.config)}</code>
              </pre>
              {canEdit && (
                <div className="action-row">
                  <button
                    type="button"
                    className="secondary small"
                    onClick={() => {
                      setEditing(rule.id);
                      setMessage(null);
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" className="link-button" onClick={() => remove(rule)}>
                    Delete
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ))}
    </>
  );
}
