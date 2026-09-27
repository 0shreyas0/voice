'use client';

import NextLink from 'next/link';
import { ChevronRight, CloudOff, Timer } from 'lucide-react';
import { Chip } from '@/components/ui/chip';
import { StatusDot } from '@/components/ui/status-dot';
import { Mono } from '@/components/ui/text';
import { formatTime, humanize } from '@/format';
import { useProtectionStatus } from './ProtectionStatus';

/** Persistent protection status line (GET /api/status, polled by ProtectionStatusProvider). */
export default function StatusHeader() {
  const { status, failed } = useProtectionStatus();

  if (!status) {
    return (
      <div role="status" aria-live="polite" className="flex min-h-10 items-center gap-2 text-small text-ink-2">
        {failed ? (
          <>
            <CloudOff aria-hidden="true" className="size-4 text-ink-3" />
            Protection status unavailable
          </>
        ) : (
          'Checking protection status…'
        )}
      </div>
    );
  }

  const isActive = status.protection_active;

  return (
    <div role="status" aria-live="polite" className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
      <Chip tone={isActive ? 'accent' : 'neutral'} icon={<StatusDot tone={isActive ? 'live' : 'off'} pulse={isActive} />}>
        {isActive ? 'Protection on' : 'Protection off'}
      </Chip>

      {isActive && status.protection_started_at && (
        <span className="text-small text-ink-2">
          since <Mono>{formatTime(status.protection_started_at)}</Mono>
        </span>
      )}
      {!isActive && <span className="text-small text-ink-2">Start a session from the phone app</span>}

      <Chip tone="outline">Sensitivity · {humanize(status.sensitivity_level)}</Chip>

      {status.pending_alert && (
        <Chip tone="sand" icon={<Timer aria-hidden="true" />}>
          Alert countdown · sends at <Mono>{formatTime(status.pending_alert.dispatch_at, true)}</Mono>
        </Chip>
      )}

      {status.active_alert_id && (
        <NextLink
          href={`/alerts/${encodeURIComponent(status.active_alert_id)}`}
          className="inline-flex h-10 items-center rounded-full"
        >
          <Chip tone="ink" icon={<StatusDot tone="current" />}>
            <span className="inline-flex items-center gap-1">
              Alert active · View
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </span>
          </Chip>
        </NextLink>
      )}
    </div>
  );
}
