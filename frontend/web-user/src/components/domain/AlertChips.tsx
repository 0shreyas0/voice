'use client';

import { Check, CircleAlert, FlaskConical } from 'lucide-react';
import type { DeliveryStatus, Resolution } from '@/api';
import { Chip, type ChipTone } from '@/components/ui/chip';
import { StatusDot } from '@/components/ui/status-dot';
import { DELIVERY_LABELS, RESOLUTION_LABELS } from '@/format';

const RESOLUTION_TONE: Record<string, ChipTone> = {
  cancelled: 'neutral',
  confirmed: 'accent',
  contact_acknowledged: 'accent',
  timed_out: 'neutral',
};

/** Outcome of an alert. An unresolved alert is the one "critical" state: solid ink, never a hue. */
export function ResolutionChip({ resolution }: { resolution: Resolution | null }) {
  if (!resolution) {
    return (
      <Chip tone="ink" icon={<StatusDot tone="current" />}>
        Open
      </Chip>
    );
  }
  return <Chip tone={RESOLUTION_TONE[resolution] ?? 'neutral'}>{RESOLUTION_LABELS[resolution] ?? resolution}</Chip>;
}

export function DeliveryChip({ status }: { status: DeliveryStatus }) {
  const label = DELIVERY_LABELS[status] ?? status;
  if (status === 'failed') {
    return (
      <Chip tone="sand" icon={<CircleAlert aria-hidden="true" />}>
        {label}
      </Chip>
    );
  }
  if (status === 'unknown') {
    return (
      <Chip tone="neutral" title="The SMS provider did not confirm delivery (e.g. test / dry-run mode).">
        {label}
      </Chip>
    );
  }
  return (
    <Chip tone="accent" icon={status === 'delivered' ? <Check aria-hidden="true" /> : undefined}>
      {label}
    </Chip>
  );
}

export function TestChip() {
  return (
    <Chip tone="outline" icon={<FlaskConical aria-hidden="true" />}>
      Test
    </Chip>
  );
}
