import type { DeliveryStatus, Resolution } from '../api';
import { DELIVERY_LABELS, RESOLUTION_LABELS } from '../format';

const RESOLUTION_VARIANT: Record<string, string> = {
  cancelled: 'badge-neutral',
  confirmed: 'badge-ok',
  auto_expired: 'badge-neutral',
  test: 'badge-neutral',
};

const DELIVERY_VARIANT: Record<DeliveryStatus, string> = {
  sent:      'badge-ok',
  delivered: 'badge-ok',
  failed:    'badge-danger',
  unknown:   'badge-neutral',
};

export function ResolutionBadge({ resolution }: { resolution: Resolution | null }) {
  if (!resolution) {
    return (
      <span className="badge badge-warn">
        <span
          style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor', display: 'inline-block', flexShrink: 0 }}
          aria-hidden="true"
        />
        Open
      </span>
    );
  }
  const variant = RESOLUTION_VARIANT[resolution] ?? 'badge-neutral';
  return <span className={`badge ${variant}`}>{RESOLUTION_LABELS[resolution] ?? resolution}</span>;
}

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  const variant = DELIVERY_VARIANT[status] ?? 'badge-neutral';
  const title =
    status === 'unknown'
      ? 'The SMS provider did not confirm delivery (e.g. test / dry-run mode).'
      : undefined;
  return (
    <span className={`badge ${variant}`} title={title}>
      {DELIVERY_LABELS[status] ?? status}
    </span>
  );
}

export function TestBadge() {
  return <span className="badge badge-test">Test</span>;
}
