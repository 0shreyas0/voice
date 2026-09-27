'use client';

import NextLink from 'next/link';
import { Check, ChevronRight, CloudOff, Play, Square, Timer, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { StatusDot } from '@/components/ui/status-dot';
import { Mono } from '@/components/ui/text';
import { formatTime, humanize } from '@/format';
import { useProtectionStatus } from './ProtectionStatus';

/** Persistent protection status line (GET /api/status, polled by ProtectionStatusProvider). */
export default function StatusHeader() {
  const { status, failed, busy, toggleProtection, cancelPendingAlert, confirmPendingAlert } = useProtectionStatus();

  if (!status) {
    return (
      <div role="status" aria-live="polite" className="flex min-h-11 items-center gap-2 text-small text-ink-2">
        {failed ? (
          <>
            <CloudOff aria-hidden="true" className="size-4 text-ink-3" />
            Protection telemetry unavailable
          </>
        ) : (
          <span className="flex items-center gap-2">
            <span className="size-2 animate-ping rounded-full bg-accent/60" />
            Connecting to SilentSignal safety engine…
          </span>
        )}
      </div>
    );
  }

  const isActive = status.protection_active;

  return (
    <div role="status" aria-live="polite" className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <Chip tone={isActive ? 'accent' : 'neutral'} icon={<StatusDot tone={isActive ? 'live' : 'off'} pulse={isActive} />}>
          {isActive ? 'Walk Protection Active' : 'Protection Standby'}
        </Chip>

        {isActive && status.protection_started_at && (
          <span className="text-small text-ink-2">
            started <Mono>{formatTime(status.protection_started_at)}</Mono>
          </span>
        )}

        <Chip tone="outline">Sensitivity: {humanize(status.sensitivity_level)}</Chip>

        {status.active_alert_id && (
          <NextLink
            href={`/alerts/${encodeURIComponent(status.active_alert_id)}`}
            className="inline-flex h-9 items-center rounded-full"
          >
            <Chip tone="ink" icon={<StatusDot tone="current" />}>
              <span className="inline-flex items-center gap-1">
                Active Incident · View Details
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </span>
            </Chip>
          </NextLink>
        )}
      </div>

      <div className="flex items-center gap-2">
        {status.pending_alert && (
          <div className="flex items-center gap-2 rounded-large border border-sand-400 bg-sand-100 px-3 py-1 dark:border-sand-700 dark:bg-sand-900/60">
            <Timer aria-hidden="true" className="size-4 text-sand-700 dark:text-sand-300" />
            <span className="text-small font-medium text-ink">
              Countdown active: sends at <Mono>{formatTime(status.pending_alert.dispatch_at, true)}</Mono>
            </span>
            <Button
              size="sm"
              tone="secondary"
              isLoading={busy}
              startContent={<X aria-hidden="true" className="size-3.5" />}
              onPress={cancelPendingAlert}
            >
              Cancel alert
            </Button>
            <Button
              size="sm"
              tone="anchor"
              isLoading={busy}
              startContent={<Check aria-hidden="true" className="size-3.5" />}
              onPress={confirmPendingAlert}
            >
              Send now
            </Button>
          </div>
        )}

        <Button
          size="sm"
          tone={isActive ? 'secondary' : 'primary'}
          isLoading={busy}
          startContent={isActive ? <Square aria-hidden="true" className="size-3.5" /> : <Play aria-hidden="true" className="size-3.5" />}
          onPress={toggleProtection}
        >
          {isActive ? 'End walk session' : 'Start walk protection'}
        </Button>
      </div>
    </div>
  );
}
