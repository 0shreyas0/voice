'use client';

import type { ComponentType, ReactNode } from 'react';
import NextLink from 'next/link';
import { CloudOff, History, KeyRound, Smartphone, Users } from 'lucide-react';
import { LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Notice } from '@/components/ui/notice';
import { StatusDot } from '@/components/ui/status-dot';
import { Eyebrow, Heading, Mono } from '@/components/ui/text';
import { formatTime, humanize } from '@/format';
import { useProtectionStatus } from './ProtectionStatus';

function Tile({
  href,
  icon: Icon,
  value,
  label,
}: {
  href: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>;
  value: ReactNode;
  label: string;
}) {
  return (
    <NextLink
      href={href}
      className="flex aspect-square flex-col justify-between rounded-medium border border-hairline bg-surface-muted p-3 transition-colors duration-200 ease-calm hover:border-hairline-strong hover:bg-surface sm:p-4"
    >
      <Icon aria-hidden="true" className="size-5 text-route" />
      <span className="flex flex-col gap-1">
        <Mono className="text-h2 text-ink sm:text-h1">{value}</Mono>
        <span className="text-small text-ink-2">{label}</span>
      </span>
    </NextLink>
  );
}

/** Dashboard lead card: protection state, three square shortcuts and how sessions work. */
export default function ProtectionSummary({
  contactsCount,
  phrasesSet,
  lastAlert,
}: {
  contactsCount: number | null;
  phrasesSet: number | null;
  /** Short label for the latest alert ("None", "Sep 27"), null while loading. */
  lastAlert: string | null;
}) {
  const { status, failed } = useProtectionStatus();
  const on = !!status?.protection_active;

  return (
    <Card as="section" aria-labelledby="protection-title">
      <div className="flex flex-col gap-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <Eyebrow>Protection</Eyebrow>
            <Heading level="h1" id="protection-title" className="flex items-center gap-3">
              {status ? (
                <>
                  <StatusDot tone={on ? 'live' : 'off'} pulse={on} />
                  {on ? 'Protection is on' : 'Protection is off'}
                </>
              ) : failed ? (
                <>
                  <CloudOff aria-hidden="true" className="size-5 text-ink-3" />
                  Status unavailable
                </>
              ) : (
                'Checking…'
              )}
            </Heading>
            <p className="text-medium text-ink-2">
              {on && status?.protection_started_at ? (
                <>
                  Your phone has been listening since <Mono>{formatTime(status.protection_started_at)}</Mono>.
                </>
              ) : on ? (
                'Your phone is listening.'
              ) : status ? (
                'Start a protected session from the SilentSignal app on your phone.'
              ) : failed ? (
                "Can't reach SilentSignal right now. Your settings are unchanged."
              ) : (
                'Loading your protection status.'
              )}
            </p>
          </div>
          {status && <Chip tone="outline">Sensitivity · {humanize(status.sensitivity_level)}</Chip>}
        </div>

        {status?.pending_alert && (
          <Notice tone="sand" title="Alert countdown">
            Messages send at <Mono>{formatTime(status.pending_alert.dispatch_at, true)}</Mono> unless your cancel word is
            said first.
          </Notice>
        )}

        {status?.active_alert_id && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-medium bg-ink px-4 py-3 text-canvas">
            <span className="flex items-center gap-3 text-medium font-medium">
              <StatusDot tone="current" />
              An alert is active
            </span>
            <LinkButton tone="secondary" href={`/alerts/${encodeURIComponent(status.active_alert_id)}`}>
              View alert
            </LinkButton>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Tile href="/contacts" icon={Users} value={contactsCount ?? '—'} label="Trusted contacts" />
          <Tile href="/settings" icon={KeyRound} value={phrasesSet === null ? '—' : `${phrasesSet}/2`} label="Safety phrases" />
          <Tile href="/alerts" icon={History} value={lastAlert ?? '—'} label="Last alert" />
        </div>

        <div className="flex items-center gap-4 rounded-medium bg-surface-muted p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-ink-2">
            <Smartphone aria-hidden="true" className="size-5" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-medium font-medium text-ink">Sessions start on your phone</p>
            <p className="text-small text-ink-2">
              Say your code word to alert your contacts. Your cancel word stops a countdown before anyone is contacted.
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
