import type { ReactNode } from 'react';
import { Archive, Check, ChevronsUp, CircleDot, FlaskConical, SignalHigh, SignalLow, SignalMedium, UserRound } from 'lucide-react';
import { ROLE_LABELS, type AlertStatus, type Role, type Severity } from '../../api';
import { STATUS_LABELS } from '../../format';
import { Chip, type ChipTone } from '../ui/Chip';

const icon = (Icon: typeof Check) => <Icon size={14} strokeWidth={2} aria-hidden />;

/*
 * Severity is not computed here: it is AdminAlert.severity from the admin backend
 * (admin_backend/services/routing_engine.py `severity()`):
 *   high   = code word used or manual hold, or fusion score >= 0.80
 *   medium = fusion score >= 0.50
 *   low    = otherwise (including a missing breakdown)
 * The API has no "critical" level, so the console shows none. Each level pairs a signal-strength icon with
 * its word, so the scale never relies on colour: low = slate outline, medium = sand, high = solid cobalt.
 */
const SEVERITY: Record<Severity, { tone: ChipTone; icon: ReactNode; label: string }> = {
  high: { tone: 'route', icon: icon(SignalHigh), label: 'High' },
  medium: { tone: 'sand', icon: icon(SignalMedium), label: 'Medium' },
  low: { tone: 'outline', icon: icon(SignalLow), label: 'Low' },
};

const SEVERITY_RULES: { severity: Severity; rule: string }[] = [
  { severity: 'high', rule: 'Code word or manual hold, or fusion score ≥ 0.80' },
  { severity: 'medium', rule: 'Fusion score ≥ 0.50' },
  { severity: 'low', rule: 'Anything lower' },
];

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEVERITY[severity] ?? { tone: 'outline' as const, icon: null, label: severity };
  return (
    <Chip tone={s.tone} icon={s.icon} title={`Severity: ${s.label}`}>
      <span className="sr-only">Severity </span>
      {s.label}
    </Chip>
  );
}

/** Legend for the severity chips, stating the backend's rule. */
export function SeverityLegend() {
  return (
    <dl className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2" aria-label="Severity legend">
      {SEVERITY_RULES.map(({ severity, rule }) => (
        <div key={severity} className="flex items-center gap-2">
          <dt>
            <SeverityBadge severity={severity} />
          </dt>
          <dd>{rule}</dd>
        </div>
      ))}
    </dl>
  );
}

const STATUS: Record<AlertStatus, { tone: ChipTone; icon: ReactNode }> = {
  new: { tone: 'muted', icon: icon(CircleDot) },
  assigned: { tone: 'route-soft', icon: icon(UserRound) },
  acknowledged: { tone: 'accent-soft', icon: icon(Check) },
  escalated: { tone: 'sand', icon: icon(ChevronsUp) },
  closed: { tone: 'outline', icon: icon(Archive) },
};

export function StatusBadge({ status }: { status: AlertStatus }) {
  const s = STATUS[status] ?? { tone: 'outline' as const, icon: null };
  return (
    <Chip tone={s.tone} icon={s.icon}>
      {STATUS_LABELS[status] ?? status}
    </Chip>
  );
}

export function RoleChip({ role }: { role: Role }) {
  return <Chip tone="muted">{ROLE_LABELS[role] ?? role}</Chip>;
}

export function TestChip() {
  return (
    <Chip tone="outline" icon={icon(FlaskConical)} title="Test alert (is_test)">
      Test
    </Chip>
  );
}
