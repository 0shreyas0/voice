'use client';

import { useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Mic, Play, ShieldAlert, ShieldCheck, Square, Timer, Volume2, X } from 'lucide-react';
import { api, type EvaluateResponse } from '@/api';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { StatusDot } from '@/components/ui/status-dot';
import { Mono } from '@/components/ui/text';
import { formatTime } from '@/format';
import { useProtectionStatus } from './ProtectionStatus';

export default function DesktopSessionHub({ codewordMasked, cancelwordMasked }: { codewordMasked?: string | null; cancelwordMasked?: string | null }) {
  const { status, busy, startProtection, stopProtection, cancelPendingAlert, confirmPendingAlert, refresh } = useProtectionStatus();
  const isActive = !!status?.protection_active;

  const [testPhrase, setTestPhrase] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<EvaluateResponse | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const [holdingSOS, setHoldingSOS] = useState(false);
  const [sosSuccess, setSosSuccess] = useState(false);

  async function onRunEvaluation(phraseToTest?: string) {
    const text = phraseToTest ?? testPhrase;
    if (!text.trim()) return;
    setEvaluating(true);
    setEvalError(null);
    setEvalResult(null);

    try {
      if (!isActive) {
        await startProtection();
      }

      const res = await api.evaluate({
        transcript: text.trim(),
        stress: 0.72,
        breathing: 0.65,
        silence_seconds: 4.2,
      });

      setEvalResult(res);
      await refresh();
    } catch (err: unknown) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  }

  async function triggerManualSOS() {
    setHoldingSOS(true);
    setEvalError(null);
    try {
      if (!isActive) {
        await startProtection();
      }
      const res = await api.evaluate({
        manual_trigger: true,
        stress: 0.85,
        transcript: 'Manual emergency trigger from desktop console',
      });
      setEvalResult(res);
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

        {/* Desktop Detection Simulation Sandbox */}
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="flex flex-col justify-between rounded-medium border border-hairline bg-surface p-4 lg:col-span-7">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-small font-medium text-ink">
                  <Mic className="size-4 text-route" aria-hidden="true" />
                  <span>Interactive Phrase & Audio Evaluation Sandbox</span>
                </div>
                <Chip tone="outline">Desktop Studio</Chip>
              </div>

              <p className="text-small text-ink-2">
                Simulate speech or background audio to verify that the backend fusion engine accurately triggers on distress and suppresses normal conversation.
              </p>

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                <Input
                  className="flex-1"
                  placeholder="Type a test phrase (e.g. your secret code word)..."
                  value={testPhrase}
                  onValueChange={setTestPhrase}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onRunEvaluation();
                  }}
                />
                <Button
                  tone="primary"
                  isLoading={evaluating}
                  isDisabled={!testPhrase.trim()}
                  onPress={() => onRunEvaluation()}
                >
                  Evaluate
                </Button>
              </div>

              {/* Preset quick test tags */}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-2xs text-ink-2">
                <span className="font-medium">Quick presets:</span>
                <button
                  type="button"
                  onClick={() => onRunEvaluation('Just grabbing groceries on my way home')}
                  className="rounded-small border border-hairline bg-surface-muted px-2 py-0.5 hover:bg-surface-muted/80 text-ink"
                >
                  Normal commute
                </button>
                <button
                  type="button"
                  onClick={() => onRunEvaluation('Can you please pick up some blue pineapple')}
                  className="rounded-small border border-hairline bg-surface-muted px-2 py-0.5 hover:bg-surface-muted/80 text-ink"
                >
                  Code word test
                </button>
                <button
                  type="button"
                  onClick={() => onRunEvaluation('All clear false alarm')}
                  className="rounded-small border border-hairline bg-surface-muted px-2 py-0.5 hover:bg-surface-muted/80 text-ink"
                >
                  Cancel word test
                </button>
              </div>
            </div>

            {/* Evaluation Result Output */}
            {evalResult && (
              <div className="mt-4 rounded-medium border border-hairline bg-surface-muted/50 p-3 text-small">
                <div className="flex items-center justify-between pb-2 border-b border-hairline">
                  <span className="font-medium text-ink">Fusion Engine Output:</span>
                  <Chip tone={evalResult.trigger ? 'sand' : 'accent'}>
                    {evalResult.trigger ? 'Triggered Alert' : 'No Distress Detected'}
                  </Chip>
                </div>
                <div className="pt-2 flex flex-wrap gap-x-4 gap-y-1 text-ink-2">
                  <span>Code Word Match: <Mono className="text-ink">{evalResult.confidence_breakdown?.codeword_used ? 'YES' : 'NO'}</Mono></span>
                  <span>Stress Score: <Mono className="text-ink">{((evalResult.confidence_breakdown?.stress as number) || 0).toFixed(2)}</Mono></span>
                  <span>Silence Duration: <Mono className="text-ink">{((evalResult.confidence_breakdown?.silence_seconds as number) || 0).toFixed(1)}s</Mono></span>
                </div>
              </div>
            )}

            {evalError && <Notice tone="sand" className="mt-3" title="Evaluation notice">{evalError}</Notice>}
          </div>

          {/* Security Posture Telemetry Card */}
          <div className="flex flex-col justify-between rounded-medium border border-hairline bg-surface p-4 lg:col-span-5">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-small font-medium text-ink">
                  <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
                  <span>Security Posture</span>
                </div>
                <Chip tone="accent">Armored</Chip>
              </div>

              <div className="flex flex-col gap-2.5 text-small">
                <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                  <span className="text-ink-2">Code Word (Trigger):</span>
                  <Mono className="font-medium text-ink">{codewordMasked ?? 'Configured'}</Mono>
                </div>
                <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                  <span className="text-ink-2">Cancel Word (Stop):</span>
                  <Mono className="font-medium text-ink">{cancelwordMasked ?? 'Configured'}</Mono>
                </div>
                <div className="flex items-center justify-between rounded-small bg-surface-muted px-3 py-2">
                  <span className="text-ink-2">Countdown Window:</span>
                  <Mono className="font-medium text-ink">30 seconds</Mono>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-small bg-surface-muted/60 p-2 text-2xs text-ink-2">
              <Volume2 className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
              <span>Zero LLMs on the dispatch path. All trigger decisions are 100% deterministic.</span>
            </div>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
