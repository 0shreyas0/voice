import type { DeliveryStatus, Resolution } from '../api';
import { DELIVERY_LABELS, RESOLUTION_LABELS } from '../format';

export function ResolutionBadge({ resolution }: { resolution: Resolution | null }) {
  if (!resolution) {
    return (
      <span className="badge">
        <span className="dot dot-warning" aria-hidden="true" />
        Open
      </span>
    );
  }
  return <span className="badge">{RESOLUTION_LABELS[resolution] ?? resolution}</span>;
}

const DELIVERY_DOT: Record<DeliveryStatus, string> = {
  sent: 'dot-good',
  delivered: 'dot-good',
  failed: 'dot-critical',
  unknown: 'dot-idle',
};

const DELIVERY_ICON: Record<DeliveryStatus, string> = { sent: '✓', delivered: '✓', failed: '✕', unknown: '?' };

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  return (
    <span
      className="badge"
      title={status === 'unknown' ? 'The SMS provider did not confirm delivery (for example in test/dry-run mode).' : undefined}
    >
      <span className={`dot ${DELIVERY_DOT[status] ?? 'dot-idle'}`} aria-hidden="true" />
      <span aria-hidden="true">{DELIVERY_ICON[status] ?? '?'}</span>
      {DELIVERY_LABELS[status] ?? status}
    </span>
  );
}

export function TestBadge() {
  return <span className="badge badge-test">Test</span>;
}
