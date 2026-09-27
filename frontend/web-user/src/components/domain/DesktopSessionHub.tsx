'use client';

import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Gauge,
  History,
  KeyRound,
  MapPin,
  Play,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Square,
  Timer,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { API_URL, api, type Alert, type ProtectionStatus } from '@/api';
import { ResolutionChip, TestChip } from '@/components/domain/AlertChips';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Notice } from '@/components/ui/notice';
import { StatusDot } from '@/components/ui/status-dot';
import { Mono } from '@/components/ui/text';
import { formatTime, humanize } from '@/format';
import { useProtectionStatus } from './ProtectionStatus';

const TELEMETRY_POLL_MS = 5000;
const ALERT_HISTORY_LIMIT = 5;

interface GpsFix {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Derived from the fields the backend actually returns on an Alert (no "status" field exists there). */
type AlertLifecycle = 'Active' | 'Dispatched' | 'Resolved' | 'Cancelled';

function alertLifecycle(a: Alert): AlertLifecycle {
  if (a.resolution === 'cancelled') return 'Cancelled';
  if (a.resolution === null) return a.queue_published_at ? 'Dispatched' : 'Active';
  return 'Resolved';
}

const LIFECYCLE_TONE: Record<AlertLifecycle, 'ink' | 'sand' | 'accent' | 'neutral'> = {
  Active: 'ink',
  Dispatched: 'sand',
  Resolved: 'accent',
  Cancelled: 'neutral',
};

function triggerTypeLabel(a: Alert): string {
  const breakdown = a.confidence_breakdown;
  if (!breakdown) return a.is_test ? 'Test dispatch' : '—';
  if (breakdown.manual_trigger) return 'Manual SOS';
  if (breakdown.codeword_used) return 'Code word';
  if (breakdown.indicators && breakdown.indicators.length > 0) return breakdown.indicators.join(', ');
  return 'Automatic detection';
}

export default function DesktopSessionHub({ codewordMasked, cancelwordMasked }: { codewordMasked?: string | null; cancelwordMasked?: string | null }) {
  const { status, busy, startProtection, stopProtection, cancelPendingAlert, confirmPendingAlert, refresh } = useProtectionStatus();
  const isActive = !!status?.protection_active;

  const [holdingSOS, setHoldingSOS] = useState(false);
  const [sosSuccess, setSosSuccess] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  // ---------- Live Acoustic Telemetry: backend connection health (polled independently) ----------
  const [connectionStatus, setConnectionStatus] = useState<ProtectionStatus | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const s = await api.getStatus();
        if (cancelled) return;
        setConnectionStatus(s);
        setConnected(true);
      } catch {
        if (cancelled) return;
        setConnected(false);
      } finally {
        if (!cancelled) setLastChecked(new Date());
      }
    }
    poll();
    const timer = window.setInterval(poll, TELEMETRY_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // ---------- Live Acoustic Telemetry: alert history ----------
  const [alertHistory, setAlertHistory] = useState<Alert[] | null>(null);
  const [alertHistoryError, setAlertHistoryError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      try {
        const page = await api.listAlerts({ limit: ALERT_HISTORY_LIMIT });
        if (!cancelled) {
          setAlertHistory(page.items);
          setAlertHistoryError(null);
        }
      } catch (err: unknown) {
        if (!cancelled) setAlertHistoryError(err instanceof Error ? err.message : 'Could not load alert history.');
      }
    }
    poll();
    const timer = window.setInterval(poll, TELEMETRY_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const latestBreakdownAlert = alertHistory?.find((a) => a.confidence_breakdown && typeof a.confidence_breakdown.score === 'number') ?? null;

  // ---------- Live Acoustic Telemetry: GPS fix ----------
  const [gpsFix, setGpsFix] = useState<GpsFix | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not available in this browser.');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setGpsError(null);
      },
      (err) => {
        setGpsError(err.code === err.PERMISSION_DENIED ? 'Location permission needed' : 'Unable to acquire GPS fix.');
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  async function triggerManualSOS() {
    setHoldingSOS(true);
    setEvalError(null);
    try {
      if (!isActive) {
        await startProtection();
      }
      await api.evaluate({ manual_trigger: true });
      setSosSuccess(true);
      await refresh();
    } catch (err: unknown) {
      setEvalError(err instanceof Error ? err.message : 'SOS trigger failed.');
    } finally {
      setHoldingSOS(false);
    }
  }

  return (
    <Card as="section" aria-labelledby="session-hub-title" className="overflow-hidden border-hairline bg-surface">
      <CardHeader
        titleId="session-hub-title"
        eyebrow="Walk Companion & Detection Console"
        title="Active Protection Hub"
        actions={
          <div className="flex items-center gap-2">
            <Chip tone={isActive ? 'accent' : 'neutral'} icon={<StatusDot tone={isActive ? 'live' : 'off'} pulse={isActive} />}>
              {isActive ? 'Live Protection Session' : 'Standby Mode'}
            </Chip>
          </div>
        }
      />

      <CardBody className="flex flex-col gap-6">
        {/* Top Control Bar */}
        <div className="flex flex-col justify-between gap-4 rounded-medium border border-hairline bg-surface-muted/60 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-full transition-colors ${
                isActive ? 'bg-live/15 text-live' : 'bg-surface text-ink-3'
              }`}
            >
              <Activity className={`size-5 ${isActive ? 'animate-pulse' : ''}`} aria-hidden="true" />
            </span>
            <div className="flex flex-col">
              <span className="text-medium font-medium text-ink">
                {isActive ? 'SilentSignal is actively monitoring distress signals' : 'Protection session is paused'}
              </span>
              <span className="text-small text-ink-2">
                {isActive && status?.protection_started_at
                  ? `Active since ${formatTime(status.protection_started_at)} · Fusion engine armed`
                  : 'Start a walk session to enable continuous audio evaluation and phrase matching'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              tone={isActive ? 'secondary' : 'primary'}
              isLoading={busy}
              startContent={isActive ? <Square className="size-4" /> : <Play className="size-4" />}
              onPress={isActive ? stopProtection : startProtection}
            >
              {isActive ? 'End walk session' : 'Start walk protection'}
            </Button>

            <Button
              tone="anchor"
              isLoading={holdingSOS}
              startContent={<ShieldAlert className="size-4 text-sand-300" />}
              onPress={triggerManualSOS}
            >
              Hold-to-Notify (SOS)
            </Button>
          </div>
        </div>

        {/* Active Countdown Warning (if pending) */}
        {status?.pending_alert && (
          <div className="flex flex-col justify-between gap-3 rounded-large border border-sand-400 bg-sand-100/90 p-4 dark:border-sand-700 dark:bg-sand-950/60 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sand-200 text-sand-700 dark:bg-sand-900 dark:text-sand-300">
                <Timer className="size-5" />
              </span>
              <div className="flex flex-col">
                <span className="text-medium font-semibold text-ink">
                  Emergency Alert Countdown In Progress
                </span>
                <span className="text-small text-ink-2">
                  Dispatching discreet SMS to trusted contacts at <Mono className="font-semibold text-ink">{formatTime(status.pending_alert.dispatch_at, true)}</Mono>. Say cancel word or click cancel below.
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button tone="secondary" isLoading={busy} onPress={cancelPendingAlert} startContent={<X className="size-4" />}>
                Cancel Alert
              </Button>
              <Button tone="anchor" isLoading={busy} onPress={confirmPendingAlert} startContent={<CheckCircle2 className="size-4" />}>
                Dispatch Now
              </Button>
            </div>
          </div>
        )}

        {/* Live Acoustic Telemetry */}
        <div className="grid gap-4 lg:grid-cols-12">
          {/* System & Sensor Telemetry */}
          <div className="flex flex-col gap-3 rounded-medium border border-hairline bg-surface p-4 lg:col-span-7">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-small font-medium text-ink">
                <Radio className="size-4 text-route" aria-hidden="true" />
                <span>Live Acoustic Telemetry</span>
              </div>
              <Chip
                tone={connected === null ? 'neutral' : connected ? 'accent' : 'sand'}
                icon={connected ? <Wifi className="size-3.5" aria-hidden="true" /> : <WifiOff className="size-3.5" aria-hidden="true" />}
              >
                {connected === null ? 'Checking…' : connected ? 'Connected' : 'Unreachable'}
              </Chip>
            </div>

            <div className="flex flex-col gap-2.5 text-small">
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2">User Backend:</span>
                <Mono className="font-medium text-ink">{API_URL}</Mono>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2">Last checked:</span>
                <Mono className="font-medium text-ink">{lastChecked ? formatTime(lastChecked.toISOString(), true) : 'Pending first check'}</Mono>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2">Protection state:</span>
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <StatusDot tone={connectionStatus?.protection_active ? 'live' : 'off'} pulse={!!connectionStatus?.protection_active} />
                  {connected === false ? 'Unknown' : connectionStatus?.protection_active ? 'Active' : 'Idle'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2">Sensitivity level:</span>
                <Mono className="font-medium text-ink">
                  {connected === false || !connectionStatus ? '—' : humanize(connectionStatus.sensitivity_level)}
                </Mono>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2 flex items-center gap-1.5"><KeyRound className="size-3.5" aria-hidden="true" />Code word:</span>
                <Mono className="font-medium text-ink">{codewordMasked ? 'Active & armed' : 'Not set'}</Mono>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2 flex items-center gap-1.5"><KeyRound className="size-3.5" aria-hidden="true" />Cancel word:</span>
                <Mono className="font-medium text-ink">{cancelwordMasked ? 'Active & armed' : 'Not set'}</Mono>
              </div>
              <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                <span className="text-ink-2 flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden="true" />GPS fix:</span>
                <Mono className="font-medium text-ink">
                  {gpsFix
                    ? `${gpsFix.lat.toFixed(5)}, ${gpsFix.lng.toFixed(5)} (±${Math.round(gpsFix.accuracy)}m)`
                    : gpsError ?? 'Acquiring GPS fix...'}
                </Mono>
              </div>
            </div>

            {latestBreakdownAlert?.confidence_breakdown && (
              <div className="mt-1 rounded-medium border border-hairline bg-surface-muted/50 p-3 text-small">
                <div className="flex items-center gap-2 pb-2 border-b border-hairline font-medium text-ink">
                  <Gauge className="size-3.5 text-route" aria-hidden="true" />
                  <span>Latest fusion confidence breakdown</span>
                </div>
                <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-ink-2">
                  <span>Score: <Mono className="text-ink">{(latestBreakdownAlert.confidence_breakdown.score as number).toFixed(2)}</Mono></span>
                  {typeof latestBreakdownAlert.confidence_breakdown.threshold === 'number' && (
                    <span>Threshold: <Mono className="text-ink">{(latestBreakdownAlert.confidence_breakdown.threshold as number).toFixed(2)}</Mono></span>
                  )}
                  {latestBreakdownAlert.confidence_breakdown.indicators && latestBreakdownAlert.confidence_breakdown.indicators.length > 0 && (
                    <span>Indicators: <Mono className="text-ink">{latestBreakdownAlert.confidence_breakdown.indicators.join(', ')}</Mono></span>
                  )}
                </div>
              </div>
            )}

            {evalError && <Notice tone="sand" className="mt-1" title="Command notice">{evalError}</Notice>}
          </div>

          {/* Live Alert History */}
          <div className="flex flex-col gap-3 rounded-medium border border-hairline bg-surface p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-small font-medium text-ink">
                <History className="size-4 text-accent" aria-hidden="true" />
                <span>Live Alert History</span>
              </div>
            </div>

            {alertHistoryError && (
              <Notice tone="sand" title="Couldn't load alert history">
                {alertHistoryError}
              </Notice>
            )}

            {!alertHistory && !alertHistoryError && <span className="text-small text-ink-2">Loading alert history…</span>}

            {alertHistory && alertHistory.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
                <ShieldCheck className="size-6 text-ink-3" aria-hidden="true" />
                <span className="text-small text-ink-2">No alerts logged yet.</span>
              </div>
            )}

            {alertHistory && alertHistory.length > 0 && (
              <ul className="flex flex-col divide-y divide-hairline">
                {alertHistory.map((a) => {
                  const lifecycle = alertLifecycle(a);
                  return (
                    <li key={a.id}>
                      <NextLink
                        href={`/alerts/${encodeURIComponent(a.id)}`}
                        className="group flex items-center gap-3 py-2.5 text-small transition-colors duration-200 ease-calm hover:bg-surface-muted focus-visible:-outline-offset-2"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Mono tabular className="text-2xs text-ink-2">{formatTime(a.triggered_at, true)}</Mono>
                            <Chip tone={LIFECYCLE_TONE[lifecycle]}>{lifecycle}</Chip>
                            {a.is_test && <TestChip />}
                          </div>
                          <span className="truncate text-2xs text-ink-3">{triggerTypeLabel(a)}</span>
                        </div>
                        <ResolutionChip resolution={a.resolution} />
                        <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform duration-200 ease-calm group-hover:translate-x-0.5" aria-hidden="true" />
                      </NextLink>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
