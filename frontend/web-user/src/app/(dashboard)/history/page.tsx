'use client';

import { useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import {
  Activity,
  Calendar,
  ChevronRight,
  Clock,
  Filter,
  Headphones,
  History,
  Info,
  MapPin,
  Mic,
  MessageSquare,
  PhoneCall,
  Radio,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Timer,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { api, errorMessage, type Alert, type ConfidenceBreakdown } from '@/api';
import { ResolutionChip, TestChip } from '@/components/domain/AlertChips';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { StatusDot } from '@/components/ui/status-dot';
import { Heading, Mono } from '@/components/ui/text';
import { formatRelative, formatTime } from '@/format';

export interface CallLogItem {
  id: string;
  session_type: 'phone_call' | 'commute_audio' | 'ambient_patrol';
  started_at: string;
  duration_seconds: number;
  stress_score_peak: number;
  codeword_detected: boolean;
  transcript_preview: string;
  full_transcript?: string;
  ai_summary: string;
  status: 'normal' | 'distress_triggered' | 'monitored_safe';
  contact_name?: string;
}

// Simulated and monitored voice session history data
const MOCK_CALL_LOGS: CallLogItem[] = [
  {
    id: 'call-log-001',
    session_type: 'phone_call',
    started_at: new Date(Date.now() - 1000 * 60 * 45).toISOString(), // 45 mins ago
    duration_seconds: 142,
    stress_score_peak: 0.88,
    codeword_detected: true,
    transcript_preview: '“...I am on my way near 4th street, blue pineapple, please check on me...”',
    full_transcript: 'User: Hey, yeah I am just heading down Elm Street.\nCaller: Sounds quiet over there.\nUser: Yes, taking the darker alley shortcut. I am on my way near 4th street, blue pineapple, please check on me.\nCaller: Got it, let me know when you arrive.\n[System: Codeword detected — Alert initiated]',
    ai_summary: 'Codeword phrase "blue pineapple" spoken naturally during telephone call. Deterministic emergency workflow initiated immediately.',
    status: 'distress_triggered',
    contact_name: 'Elena Rostova',
  },
  {
    id: 'call-log-002',
    session_type: 'commute_audio',
    started_at: new Date(Date.now() - 1000 * 60 * 60 * 5).toISOString(), // 5 hours ago
    duration_seconds: 780,
    stress_score_peak: 0.32,
    codeword_detected: false,
    transcript_preview: '“...commute walk through North Station concourse, steady pacing...”',
    full_transcript: 'Monitored ambient speech and footstep telemetry for 13 minutes. Baseline acoustic noise measured at 48 dB. No elevated stress or irregular respiration detected.',
    ai_summary: 'Standard evening commute audio walk. Zero anomalies detected; session concluded safely.',
    status: 'monitored_safe',
  },
  {
    id: 'call-log-003',
    session_type: 'phone_call',
    started_at: new Date(Date.now() - 1000 * 60 * 60 * 26).toISOString(), // yesterday
    duration_seconds: 310,
    stress_score_peak: 0.41,
    codeword_detected: false,
    transcript_preview: '“...checking in with roommate about dinner, regular acoustic levels...”',
    full_transcript: 'User: Hey, just walking home from the lab now.\nContact: Cool, need anything from the store?\nUser: No all good, should be back in 10 minutes.',
    ai_summary: 'Casual incoming call monitored in background. Acoustic baseline within standard non-distress distribution.',
    status: 'monitored_safe',
    contact_name: 'Marcus Vance',
  },
  {
    id: 'call-log-004',
    session_type: 'ambient_patrol',
    started_at: new Date(Date.now() - 1000 * 60 * 60 * 48).toISOString(), // 2 days ago
    duration_seconds: 1200,
    stress_score_peak: 0.74,
    codeword_detected: false,
    transcript_preview: '“...sudden pitch shift and rapid breathing detected near South Bridge...”',
    full_transcript: 'Elevated acoustic pitch and 12s silence pause detected at 23:14. Fusion engine evaluated confidence at 0.74. User did not speak codeword; session resumed and concluded normally.',
    ai_summary: 'Mild acoustic elevation recorded during late-night route. Stayed below confirmation threshold; no external SMS dispatched.',
    status: 'normal',
  },
];

type HistoryTab = 'all' | 'alerts' | 'calls';

export default function HistoryPage() {
  const [activeTab, setActiveTab] = useState<HistoryTab>('all');
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedCallId, setSelectedCallId] = useState<string | null>(MOCK_CALL_LOGS[0].id);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listAlerts({ limit: 20 })
      .then((page) => {
        if (cancelled) return;
        setAlerts(page.items);
        if (page.items.length > 0) {
          setSelectedAlertId(page.items[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedCall = useMemo(
    () => MOCK_CALL_LOGS.find((c) => c.id === selectedCallId) ?? MOCK_CALL_LOGS[0],
    [selectedCallId]
  );

  const selectedAlert = useMemo(
    () => alerts?.find((a) => a.id === selectedAlertId) ?? alerts?.[0] ?? null,
    [alerts, selectedAlertId]
  );

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Continuous Protection Archives"
          title="Incident & Call Conversation History"
          description="Access audit logs of emergency dispatches, background phone call monitoring, audio commute sessions, and automated speech transcripts."
        />
        <div className="flex items-center gap-2">
          <Chip tone="neutral" icon={<History className="size-3.5" />}>
            {(alerts?.length ?? 0) + MOCK_CALL_LOGS.length} Total Records
          </Chip>
        </div>
      </div>

      {/* Segmented Tab Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-small font-medium transition-colors ${
            activeTab === 'all'
              ? 'bg-ink text-canvas dark:bg-canvas dark:text-ink'
              : 'bg-surface-muted text-ink-2 hover:bg-surface hover:text-ink border border-hairline'
          }`}
        >
          <Activity className="size-4" />
          <span>Unified Timeline</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('alerts')}
          className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-small font-medium transition-colors ${
            activeTab === 'alerts'
              ? 'bg-ink text-canvas dark:bg-canvas dark:text-ink'
              : 'bg-surface-muted text-ink-2 hover:bg-surface hover:text-ink border border-hairline'
          }`}
        >
          <ShieldAlert className="size-4" />
          <span>Distress Alerts ({alerts?.length ?? 0})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('calls')}
          className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-small font-medium transition-colors ${
            activeTab === 'calls'
              ? 'bg-ink text-canvas dark:bg-canvas dark:text-ink'
              : 'bg-surface-muted text-ink-2 hover:bg-surface hover:text-ink border border-hairline'
          }`}
        >
          <PhoneCall className="size-4" />
          <span>Call & Audio Logs ({MOCK_CALL_LOGS.length})</span>
        </button>
      </div>

      {error && <Notice tone="sand" title="Couldn't load incident records">{error}</Notice>}

      {/* SECTION 1: Phone Calls & Conversation History */}
      {(activeTab === 'all' || activeTab === 'calls') && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PhoneCall className="size-5 text-route" />
              <Heading level="h2" className="text-base font-semibold">
                Voice & Phone Call Audio History (Mobile-First Protection)
              </Heading>
            </div>
            <span className="text-2xs text-ink-3">Protected under on-device acoustic engine</span>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Call List */}
            <div className="flex flex-col gap-3 lg:col-span-6">
              <Card className="divide-y divide-hairline">
                {MOCK_CALL_LOGS.map((call) => {
                  const isSelected = selectedCall?.id === call.id;
                  return (
                    <div
                      key={call.id}
                      onClick={() => setSelectedCallId(call.id)}
                      className={`flex cursor-pointer flex-col gap-2 p-4 transition-colors ${
                        isSelected
                          ? 'bg-surface-muted/90 border-l-3 border-l-route'
                          : 'hover:bg-surface-muted/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <StatusDot
                            tone={
                              call.status === 'distress_triggered'
                                ? 'sand'
                                : call.status === 'monitored_safe'
                                ? 'live'
                                : 'off'
                            }
                          />
                          <span className="font-semibold text-ink">
                            {call.session_type === 'phone_call'
                              ? `Phone Call ${call.contact_name ? `(${call.contact_name})` : ''}`
                              : call.session_type === 'commute_audio'
                              ? 'Commute Walk Monitoring'
                              : 'Ambient Audio Session'}
                          </span>
                        </div>
                        <span className="text-2xs text-ink-3">{formatRelative(call.started_at)}</span>
                      </div>

                      <p className="line-clamp-2 text-small text-ink-2 italic font-serif">
                        {call.transcript_preview}
                      </p>

                      <div className="flex items-center justify-between pt-1 text-2xs text-ink-3">
                        <span className="flex items-center gap-1">
                          <Clock className="size-3" /> {Math.floor(call.duration_seconds / 60)}m {call.duration_seconds % 60}s
                        </span>
                        <div className="flex items-center gap-2">
                          {call.codeword_detected && (
                            <Chip tone="accent">Code Word Spoken</Chip>
                          )}
                          <Chip tone={call.stress_score_peak > 0.7 ? 'sand' : 'neutral'}>
                            Stress Peak: {Math.round(call.stress_score_peak * 100)}%
                          </Chip>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </Card>
            </div>

            {/* Selected Call Detail */}
            <div className="lg:col-span-6">
              {selectedCall ? (
                <Card className="sticky top-6 border-hairline bg-surface">
                  <CardHeader
                    eyebrow={
                      selectedCall.session_type === 'phone_call'
                        ? 'Call Telemetry & Audio Transcript'
                        : 'Session Audio Telemetry'
                    }
                    title={
                      selectedCall.session_type === 'phone_call'
                        ? `Call with ${selectedCall.contact_name ?? 'Contact'}`
                        : 'Acoustic Commute Log'
                    }
                    description={`Recorded at ${formatTime(selectedCall.started_at, true)} (${formatRelative(selectedCall.started_at)})`}
                    actions={
                      <Chip
                        tone={
                          selectedCall.status === 'distress_triggered'
                            ? 'accent'
                            : selectedCall.status === 'monitored_safe'
                            ? 'neutral'
                            : 'outline'
                        }
                      >
                        {selectedCall.status === 'distress_triggered'
                          ? 'Alert Fired'
                          : selectedCall.status === 'monitored_safe'
                          ? 'Verified Safe'
                          : 'Normal'}
                      </Chip>
                    }
                  />
                  <CardBody className="flex flex-col gap-4">
                    <div className="flex flex-col gap-2 rounded-medium border border-hairline bg-surface-muted p-3">
                      <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">
                        AI Liaison & Telemetry Summary
                      </span>
                      <p className="text-small text-ink">{selectedCall.ai_summary}</p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">
                        Full Monitored Transcript
                      </span>
                      <div className="rounded-medium border border-hairline bg-surface-muted/60 p-3 font-mono text-xs leading-relaxed text-ink-2 whitespace-pre-wrap">
                        {selectedCall.full_transcript ?? selectedCall.transcript_preview}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-hairline pt-3 text-2xs">
                      <div>
                        <span className="text-ink-3">Duration:</span>
                        <p className="font-semibold text-ink">
                          {Math.floor(selectedCall.duration_seconds / 60)} min {selectedCall.duration_seconds % 60} sec
                        </p>
                      </div>
                      <div>
                        <span className="text-ink-3">Max Stress Level:</span>
                        <p className="font-semibold text-ink">
                          {(selectedCall.stress_score_peak * 100).toFixed(0)}%
                        </p>
                      </div>
                    </div>
                  </CardBody>
                </Card>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Distress Incidents & Dispatch Log */}
      {(activeTab === 'all' || activeTab === 'alerts') && (
        <div className="flex flex-col gap-4 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-5 text-route" />
              <Heading level="h2" className="text-base font-semibold">
                Emergency Alert & Dispatch Incident History
              </Heading>
            </div>
            <span className="text-2xs text-ink-3">Backend authoritative fusion records</span>
          </div>

          {!alerts && !error && <Loading label="Loading alert records" rows={3} />}

          {alerts && alerts.length === 0 && (
            <Card>
              <div className="flex flex-col items-center justify-center p-10 text-center">
                <ShieldCheck className="size-8 text-emerald-500" />
                <Heading level="h3" className="mt-2 text-small font-semibold">
                  No Emergency Alerts Triggered
                </Heading>
                <p className="mt-1 text-2xs text-ink-3">
                  All commute sessions and calls have completed safely with no emergency dispatches.
                </p>
              </div>
            </Card>
          )}

          {alerts && alerts.length > 0 && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="flex flex-col gap-3 lg:col-span-6">
                <Card className="divide-y divide-hairline">
                  {alerts.map((a) => {
                    const isSelected = selectedAlert?.id === a.id;
                    return (
                      <div
                        key={a.id}
                        onClick={() => setSelectedAlertId(a.id)}
                        className={`flex cursor-pointer flex-col gap-2 p-4 transition-colors ${
                          isSelected
                            ? 'bg-surface-muted/90 border-l-3 border-l-route'
                            : 'hover:bg-surface-muted/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <StatusDot tone={a.resolution === 'confirmed' ? 'current' : 'off'} />
                            <span className="font-semibold text-ink">{formatRelative(a.triggered_at)}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {a.is_test && <TestChip />}
                            <ResolutionChip resolution={a.resolution} />
                          </div>
                        </div>

                        <p className="line-clamp-2 text-small text-ink-2">
                          {a.summary_text ?? 'Awaiting automated incident telemetry analysis.'}
                        </p>

                        <div className="flex items-center justify-between pt-1 text-2xs text-ink-3">
                          <span>{formatTime(a.triggered_at, true)}</span>
                          {a.confidence_breakdown?.codeword_used && (
                            <Chip tone="accent">Code Word Spoken</Chip>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </div>

              <div className="lg:col-span-6">
                {selectedAlert ? (
                  <Card className="sticky top-6 border-hairline bg-surface">
                    <CardHeader
                      eyebrow={`Incident ID: ${selectedAlert.id.slice(0, 8)}`}
                      title="Incident Telemetry Details"
                      description={`Triggered at ${formatTime(selectedAlert.triggered_at, true)}`}
                      actions={<ResolutionChip resolution={selectedAlert.resolution} />}
                    />
                    <CardBody className="flex flex-col gap-4">
                      <div className="rounded-medium border border-hairline bg-surface-muted p-3">
                        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">
                          Incident Summary
                        </span>
                        <p className="mt-1 text-small text-ink">
                          {selectedAlert.summary_text ?? 'Fusion engine evaluated distress telemetry and triggered contact notification.'}
                        </p>
                      </div>

                      {selectedAlert.confidence_breakdown && (
                        <div className="flex flex-col gap-2">
                          <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">
                            Fusion Engine Signals
                          </span>
                          <div className="grid grid-cols-3 gap-2">
                            <div className="rounded-medium border border-hairline bg-surface-muted/60 p-2 text-center">
                              <span className="text-3xs text-ink-3">Acoustic Stress</span>
                              <p className="font-mono text-small font-bold text-ink">
                                {selectedAlert.confidence_breakdown.stress
                                  ? `${(selectedAlert.confidence_breakdown.stress * 100).toFixed(0)}%`
                                  : 'N/A'}
                              </p>
                            </div>
                            <div className="rounded-medium border border-hairline bg-surface-muted/60 p-2 text-center">
                              <span className="text-3xs text-ink-3">Irregular Respiration</span>
                              <p className="font-mono text-small font-bold text-ink">
                                {selectedAlert.confidence_breakdown.breathing
                                  ? `${(selectedAlert.confidence_breakdown.breathing * 100).toFixed(0)}%`
                                  : 'N/A'}
                              </p>
                            </div>
                            <div className="rounded-medium border border-hairline bg-surface-muted/60 p-2 text-center">
                              <span className="text-3xs text-ink-3">Silence Gap</span>
                              <p className="font-mono text-small font-bold text-ink">
                                {selectedAlert.confidence_breakdown.silence_seconds !== undefined
                                  ? `${selectedAlert.confidence_breakdown.silence_seconds}s`
                                  : '0s'}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex justify-end pt-2">
                        <NextLink
                          href={`/alerts/${encodeURIComponent(selectedAlert.id)}`}
                          className="inline-flex items-center gap-1.5 text-small font-medium text-route hover:underline"
                        >
                          <span>View Full Incident & Dispatch Details</span>
                          <ChevronRight className="size-4" />
                        </NextLink>
                      </div>
                    </CardBody>
                  </Card>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
