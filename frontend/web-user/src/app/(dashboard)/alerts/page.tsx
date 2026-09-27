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
import { api, errorMessage, type Alert } from '@/api';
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

  const [filter, setFilter] = useState<FilterType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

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
