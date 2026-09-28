'use client';

import { useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import {
  Activity,
  ArrowRight,
  ExternalLink,
  Filter,
  History,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Timer,
  Volume2,
} from 'lucide-react';
import { api, errorMessage, type Alert, type SafetyConfig } from '@/api';
import { ResolutionChip, TestChip } from '@/components/domain/AlertChips';
import { Button, LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { StatusDot } from '@/components/ui/status-dot';
import { Heading, Mono } from '@/components/ui/text';
import { formatRelative, formatTime } from '@/format';

const PAGE_SIZE = 15;

type FilterType = 'all' | 'confirmed' | 'cancelled' | 'test';

export default function AlertsPage() {
  const [items, setItems] = useState<Alert[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [config, setConfig] = useState<SafetyConfig | null>(null);

  const [filter, setFilter] = useState<FilterType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Phrase and sensitivity editor states
  const [newCodeword, setNewCodeword] = useState('');
  const [codewordSaving, setCodewordSaving] = useState(false);
  const [codewordError, setCodewordError] = useState<string | null>(null);
  const [codewordSuccess, setCodewordSuccess] = useState(false);

  const [newCancelword, setNewCancelword] = useState('');
  const [cancelwordSaving, setCancelwordSaving] = useState(false);
  const [cancelwordError, setCancelwordError] = useState<string | null>(null);
  const [cancelwordSuccess, setCancelwordSuccess] = useState(false);

  const [sensitivitySaving, setSensitivitySaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listAlerts({ limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.next_before);
        if (page.items.length > 0) {
          setSelectedId(page.items[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    api
      .getConfig()
      .then((next) => {
        if (!cancelled) setConfig(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function loadOlder() {
    if (!cursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.listAlerts({ limit: PAGE_SIZE, before: cursor });
      setItems((prev) => {
        const seen = new Set((prev ?? []).map((a) => a.id));
        return [...(prev ?? []), ...page.items.filter((a) => !seen.has(a.id))];
      });
      setCursor(page.next_before);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  const filteredItems = useMemo(() => {
    if (!items) return null;
    return items.filter((a) => {
      if (filter === 'confirmed') return a.resolution === 'confirmed';
      if (filter === 'cancelled') return a.resolution === 'cancelled';
      if (filter === 'test') return a.is_test;
      return true;
    });
  }, [items, filter]);

  const selectedAlert = useMemo(() => {
    if (!filteredItems || !selectedId) return filteredItems?.[0] ?? null;
    return filteredItems.find((a) => a.id === selectedId) ?? filteredItems[0] ?? null;
  }, [filteredItems, selectedId]);

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Audit Trail"
          title="Incident History & Safety Archive"
          description="Review every detected distress incident, countdown event, and contact dispatch log with full fusion engine confidence telemetry."
        />
        {items && (
          <div className="flex items-center gap-2">
            <Chip tone="neutral" icon={<History className="size-3.5" />}>
              {items.length} incidents logged
            </Chip>
          </div>
        )}
      </div>

      {/* Safety Word & Alert Policy Configuration with Inline Editor */}
      {config && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Codeword & Cancelword Editor */}
          <Card as="section" aria-label="Safety Words Management" className="border-hairline bg-surface">
            <CardHeader
              eyebrow="Discreet Voice Triggers"
              title="Safe Word & Cancel Word Configuration"
              description="Configure secret voice phrases validated by the backend engine. The codeword triggers an instant alert, while the cancelword cancels the countdown."
            />
            <CardBody className="flex flex-col gap-6">
              {/* Codeword Section */}
              <div className="flex flex-col gap-3 rounded-large border border-hairline bg-surface-muted/50 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">Code Word (Safe Trigger)</span>
                    <Chip tone={config.codeword_set ? 'accent' : 'neutral'}>
                      {config.codeword_set ? 'Active' : 'Not Set'}
                    </Chip>
                  </div>
                  {config.codeword_masked && (
                    <Mono className="text-small font-bold text-ink">{config.codeword_masked}</Mono>
                  )}
                </div>
                <p className="text-2xs text-ink-3">
                  Say this naturally during a call or walk to silently dispatch an emergency alert to your contacts.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCodeword.trim()) return;
                    setCodewordSaving(true);
                    setCodewordError(null);
                    setCodewordSuccess(false);
                    try {
                      const updated = await api.setCodeword(newCodeword.trim());
                      setConfig(updated);
                      setNewCodeword('');
                      setCodewordSuccess(true);
                    } catch (err) {
                      setCodewordError(errorMessage(err));
                    } finally {
                      setCodewordSaving(false);
                    }
                  }}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center"
                >
                  <input
                    type="text"
                    value={newCodeword}
                    onChange={(e) => {
                      setNewCodeword(e.target.value);
                      setCodewordError(null);
                      setCodewordSuccess(false);
                    }}
                    placeholder="Enter new code word (e.g. blue pineapple)"
                    className="flex-1 rounded-medium border border-hairline bg-surface px-3 py-1.5 text-small text-ink placeholder:text-ink-4 focus:outline-none focus:ring-1 focus:ring-route"
                  />
                  <Button
                    type="submit"
                    tone="primary"
                    size="sm"
                    isLoading={codewordSaving}
                    isDisabled={!newCodeword.trim()}
                  >
                    Save Code Word
                  </Button>
                </form>
                {codewordError && <p className="text-2xs text-sand-600 dark:text-sand-400">{codewordError}</p>}
                {codewordSuccess && (
                  <p className="text-2xs text-emerald-600 dark:text-emerald-400">
                    ✓ Code word updated and armed across all sessions.
                  </p>
                )}
              </div>

              {/* Cancelword Section */}
              <div className="flex flex-col gap-3 rounded-large border border-hairline bg-surface-muted/50 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">Cancel Word (Stop Countdown)</span>
                    <Chip tone={config.cancelword_set ? 'accent' : 'neutral'}>
                      {config.cancelword_set ? 'Active' : 'Not Set'}
                    </Chip>
                  </div>
                  {config.cancelword_masked && (
                    <Mono className="text-small font-bold text-ink">{config.cancelword_masked}</Mono>
                  )}
                </div>
                <p className="text-2xs text-ink-3">
                  Say this during the 30-second countdown window to abort dispatch before any SMS is sent.
                </p>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCancelword.trim()) return;
                    setCancelwordSaving(true);
                    setCancelwordError(null);
                    setCancelwordSuccess(false);
                    try {
                      const updated = await api.setCancelword(newCancelword.trim());
                      setConfig(updated);
                      setNewCancelword('');
                      setCancelwordSuccess(true);
                    } catch (err) {
                      setCancelwordError(errorMessage(err));
                    } finally {
                      setCancelwordSaving(false);
                    }
                  }}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center"
                >
                  <input
                    type="text"
                    value={newCancelword}
                    onChange={(e) => {
                      setNewCancelword(e.target.value);
                      setCancelwordError(null);
                      setCancelwordSuccess(false);
                    }}
                    placeholder="Enter new cancel word (e.g. safe harbor)"
                    className="flex-1 rounded-medium border border-hairline bg-surface px-3 py-1.5 text-small text-ink placeholder:text-ink-4 focus:outline-none focus:ring-1 focus:ring-route"
                  />
                  <Button
                    type="submit"
                    tone="secondary"
                    size="sm"
                    isLoading={cancelwordSaving}
                    isDisabled={!newCancelword.trim()}
                  >
                    Save Cancel Word
                  </Button>
                </form>
                {cancelwordError && <p className="text-2xs text-sand-600 dark:text-sand-400">{cancelwordError}</p>}
                {cancelwordSuccess && (
                  <p className="text-2xs text-emerald-600 dark:text-emerald-400">
                    ✓ Cancel word updated and active.
                  </p>
                )}
              </div>
            </CardBody>
          </Card>

          {/* Sensitivity & Dispatch Rules */}
          <Card as="section" aria-label="Detection Sensitivity and Policies" className="border-hairline bg-surface">
            <CardHeader
              eyebrow="Telemetry Thresholds"
              title="Detection Sensitivity Level"
              description="Calibrates the fusion engine's threshold for acoustic stress, irregular respiration, and silence."
            />
            <CardBody className="flex flex-col gap-4">
              <div className="grid gap-2">
                {[
                  {
                    level: 'low' as const,
                    name: 'Low Sensitivity',
                    desc: 'Requires strong combined distress signals; suited for noisy public transit.',
                  },
                  {
                    level: 'medium' as const,
                    name: 'Medium Sensitivity (Recommended)',
                    desc: 'Balanced detection curve for standard commutes and evening walks.',
                  },
                  {
                    level: 'high' as const,
                    name: 'High Sensitivity',
                    desc: 'High readiness with faster trigger response for isolated nighttime routes.',
                  },
                ].map((item) => (
                  <button
                    key={item.level}
                    type="button"
                    onClick={async () => {
                      if (config.sensitivity_level === item.level) return;
                      setSensitivitySaving(true);
                      try {
                        const updated = await api.setSensitivity(item.level);
                        setConfig(updated);
                      } catch (err) {
                        setError(errorMessage(err));
                      } finally {
                        setSensitivitySaving(false);
                      }
                    }}
                    disabled={sensitivitySaving}
                    className={`flex flex-col gap-1 rounded-medium border p-3 text-left transition-colors ${
                      config.sensitivity_level === item.level
                        ? 'border-route bg-surface-muted/90 shadow-xs'
                        : 'border-hairline bg-surface hover:bg-surface-muted/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-small font-semibold text-ink">{item.name}</span>
                      {config.sensitivity_level === item.level && (
                        <Chip tone="accent">Active</Chip>
                      )}
                    </div>
                    <span className="text-2xs text-ink-3">{item.desc}</span>
                  </button>
                ))}
              </div>

              <div className="mt-2 rounded-medium border border-hairline bg-surface-muted/30 p-3 text-2xs text-ink-3">
                <p className="font-semibold text-ink-2">Deterministic Engine Guarantee:</p>
                <p className="mt-1">
                  Spoken codewords immediately bypass acoustic thresholds to trigger dispatch. The 30s countdown guarantees cancel window safety before external contact dispatch.
                </p>
              </div>
            </CardBody>
          </Card>
        </div>
      )}

      {error && <Notice tone="sand" title="Couldn't load alerts">{error}</Notice>}
      {!items && !error && <Loading label="Loading incident records" rows={4} />}

      {items && items.length === 0 && (
        <Card>
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-surface-muted text-ink-3">
              <ShieldCheck className="size-6" />
            </span>
            <Heading level="h2" className="mt-3">No Alerts Recorded</Heading>
            <p className="mt-1 text-medium text-ink-2 max-w-md">
              Your commute sessions have had no distress triggers. If an alert is ever initiated by audio stress, silence, or your secret phrase, it will appear here.
            </p>
          </div>
        </Card>
      )}

      {items && items.length > 0 && (
        <div className="flex flex-col gap-6">
          {/* Desktop Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 mr-2 text-small font-medium text-ink-2">
              <Filter className="size-4" />
              <span>Filter:</span>
            </div>
            {(
              [
                { id: 'all', label: 'All Incidents' },
                { id: 'confirmed', label: 'Confirmed Dispatches' },
                { id: 'cancelled', label: 'Cancelled in Countdown' },
                { id: 'test', label: 'Test Alerts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-full px-3.5 py-1 text-small font-medium transition-colors ${
                  filter === tab.id
                    ? 'bg-ink text-canvas dark:bg-canvas dark:text-ink'
                    : 'bg-surface-muted text-ink-2 hover:bg-surface hover:text-ink border border-hairline'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Master-Detail Desktop Layout */}
          <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
            {/* Left Column: Incidents List (7 cols) */}
            <div className="flex flex-col gap-3 lg:col-span-7">
              <Card as="section" aria-label="Incident List" className="divide-y divide-hairline">
                {filteredItems && filteredItems.length === 0 && (
                  <div className="p-8 text-center text-small text-ink-2">
                    No incidents match this filter.
                  </div>
                )}
                {filteredItems?.map((a) => {
                  const isSelected = selectedAlert?.id === a.id;
                  return (
                    <div
                      key={a.id}
                      onClick={() => setSelectedId(a.id)}
                      className={`flex cursor-pointer flex-col gap-2 p-4 transition-colors ${
                        isSelected
                          ? 'bg-surface-muted/90 border-l-3 border-l-route'
                          : 'hover:bg-surface-muted/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <StatusDot tone={a.resolution === 'confirmed' ? 'current' : 'off'} />
                          <span className="font-semibold text-ink">
                            {formatRelative(a.triggered_at)}
                          </span>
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
                        {a.confidence_breakdown?.manual_trigger && (
                          <Chip tone="sand">SOS Held</Chip>
                        )}
                      </div>
                    </div>
                  );
                })}
              </Card>

              {cursor && (
                <div className="flex justify-center pt-2">
                  <Button tone="secondary" onPress={loadOlder} isLoading={loadingMore}>
                    {loadingMore ? 'Loading…' : 'Load older records'}
                  </Button>
                </div>
              )}
            </div>

            {/* Right Column: Sticky Incident Inspector (5 cols) */}
            <div className="flex flex-col gap-6 lg:col-span-5">
              {selectedAlert ? (
                <Card as="aside" aria-label="Incident Details" className="sticky top-20 border-hairline bg-surface">
                  <CardHeader
                    eyebrow="Incident Telemetry"
                    title="Inspection Details"
                    actions={
                      <LinkButton
                        tone="secondary"
                        size="sm"
                        href={`/alerts/${encodeURIComponent(selectedAlert.id)}`}
                        startContent={<ExternalLink className="size-3.5" />}
                      >
                        Full Audit Page
                      </LinkButton>
                    }
                  />
                  <CardBody className="flex flex-col gap-5">
                    {/* Resolution Status Banner */}
                    <div className="flex items-center justify-between rounded-medium bg-surface-muted p-3">
                      <span className="text-small text-ink-2">Final Resolution:</span>
                      <div className="flex items-center gap-1.5">
                        {selectedAlert.is_test && <TestChip />}
                        <ResolutionChip resolution={selectedAlert.resolution} />
                      </div>
                    </div>

                    {/* Incident Summary */}
                    <div className="flex flex-col gap-1.5">
                      <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">Summary</span>
                      <p className="rounded-medium border border-hairline bg-surface-muted/40 p-3 text-small text-ink leading-relaxed">
                        {selectedAlert.summary_text ?? 'No AI review summary available for this record.'}
                      </p>
                    </div>

                    {/* Sensor Breakdown Telemetry */}
                    <div className="flex flex-col gap-2">
                      <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">Fusion Confidence Scores</span>
                      <div className="grid grid-cols-2 gap-2 text-small">
                        <div className="rounded-medium bg-surface-muted p-2.5">
                          <span className="text-2xs text-ink-2">Acoustic Stress</span>
                          <p className="font-mono text-medium font-semibold text-ink">
                            {((selectedAlert.confidence_breakdown?.stress as number) || 0).toFixed(2)}
                          </p>
                        </div>
                        <div className="rounded-medium bg-surface-muted p-2.5">
                          <span className="text-2xs text-ink-2">Breathing Instability</span>
                          <p className="font-mono text-medium font-semibold text-ink">
                            {((selectedAlert.confidence_breakdown?.breathing as number) || 0).toFixed(2)}
                          </p>
                        </div>
                        <div className="rounded-medium bg-surface-muted p-2.5">
                          <span className="text-2xs text-ink-2">Silence Following Event</span>
                          <p className="font-mono text-medium font-semibold text-ink">
                            {((selectedAlert.confidence_breakdown?.silence_seconds as number) || 0).toFixed(1)}s
                          </p>
                        </div>
                        <div className="rounded-medium bg-surface-muted p-2.5">
                          <span className="text-2xs text-ink-2">Composite Score</span>
                          <p className="font-mono text-medium font-semibold text-ink">
                            {((selectedAlert.confidence_breakdown?.score as number) || 0).toFixed(2)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Location Coordinates */}
                    {selectedAlert.location_lat && selectedAlert.location_lng && (
                      <div className="flex flex-col gap-2">
                        <span className="text-2xs font-semibold uppercase tracking-wider text-ink-3">Coordinates at Trigger</span>
                        <a
                          href={`https://maps.google.com/?q=${selectedAlert.location_lat},${selectedAlert.location_lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between rounded-medium border border-hairline bg-surface-muted/60 p-3 hover:bg-surface-muted text-small text-ink"
                        >
                          <div className="flex items-center gap-2">
                            <MapPin className="size-4 text-route" />
                            <Mono>{selectedAlert.location_lat.toFixed(4)}, {selectedAlert.location_lng.toFixed(4)}</Mono>
                          </div>
                          <ExternalLink className="size-3.5 text-ink-3" />
                        </a>
                      </div>
                    )}

                    <div className="pt-2 text-center">
                      <NextLink
                        href={`/alerts/${encodeURIComponent(selectedAlert.id)}`}
                        className="inline-flex items-center gap-1.5 text-small font-medium text-route hover:underline"
                      >
                        <span>View contact SMS delivery dispatches</span>
                        <ArrowRight className="size-3.5" />
                      </NextLink>
                    </div>
                  </CardBody>
                </Card>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
