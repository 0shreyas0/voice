import { ROLE_LABELS, type AlertStatus, type HealthState, type Role, type Severity } from '../api';
import { STATUS_LABELS } from '../format';

// Status colors are reserved for meaning and always pair a distinct shape icon with a text label,
// so nothing depends on color alone (dataviz status rule).

const SEVERITY: Record<Severity, { tone: string; icon: string; label: string }> = {
  high: { tone: 'tone-critical', icon: '▲', label: 'High' },
  medium: { tone: 'tone-serious', icon: '◆', label: 'Medium' },
  low: { tone: 'tone-warning', icon: '●', label: 'Low' },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEVERITY[severity] ?? { tone: 'tone-idle', icon: '●', label: severity };
  return (
    <span className="badge">
      <span className={`badge-icon ${s.tone}`} aria-hidden="true">
        {s.icon}
      </span>
      <span className="visually-hidden">Severity </span>
      {s.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: AlertStatus }) {
  return <span className={`badge status-${status}`}>{STATUS_LABELS[status] ?? status}</span>;
}

const HEALTH: Record<HealthState, { tone: string; icon: string; label: string }> = {
  healthy: { tone: 'tone-good', icon: '✓', label: 'Healthy' },
  unhealthy: { tone: 'tone-critical', icon: '✕', label: 'Unhealthy' },
  unconfigured: { tone: 'tone-idle', icon: '–', label: 'Not configured' },
};

export function HealthBadge({ status }: { status: HealthState }) {
  const h = HEALTH[status] ?? { tone: 'tone-idle', icon: '?', label: status };
  return (
    <span className="badge">
      <span className={`badge-icon ${h.tone}`} aria-hidden="true">
        {h.icon}
      </span>
      {h.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  return <span className="badge badge-role">{ROLE_LABELS[role] ?? role}</span>;
}

export function TestBadge() {
  return <span className="badge badge-test">Test</span>;
}
