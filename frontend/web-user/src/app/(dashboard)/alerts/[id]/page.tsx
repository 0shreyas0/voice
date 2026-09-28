'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { api, ApiError, errorMessage, type AlertDetail } from '@/api';
import BeaconChain from '@/components/beacon/BeaconChain';
import { ResolutionChip, TestChip } from '@/components/domain/AlertChips';
import ConfidenceChart from '@/components/domain/ConfidenceChart';
import DispatchLog from '@/components/domain/DispatchLog';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { BackLink, TextLink } from '@/components/ui/link';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { Eyebrow, Heading, Mono } from '@/components/ui/text';
import { formatDateTime, formatDuration, mapsLink, RESOLUTION_LABELS, resolutionMethodLabel } from '@/format';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-hairline py-3 last:border-b-0 sm:grid sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-small text-ink-2">{label}</dt>
      <dd className="text-medium text-ink">{children}</dd>
    </div>
  );
}

export default function AlertDetailPage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';
  const [alert, setAlert] = useState<AlertDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setAlert(null);
    setError(null);
    api
      .getAlert(id)
      .then((a) => { if (!cancelled) setAlert(a); })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError && err.status === 404 ? 'This alert could not be found.' : errorMessage(err));
      });
    return () => { cancelled = true; };
  }, [id]);

  const back = <BackLink href="/alerts">All alerts</BackLink>;

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Notice tone="sand" title="Couldn't open this alert">{error}</Notice>
      </div>
    );
  }

  if (!alert) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Loading label="Loading alert" rows={4} />
      </div>
    );
  }

  const link = mapsLink(alert.location_lat, alert.location_lng);
  const duration = alert.resolved_at ? formatDuration(alert.triggered_at, alert.resolved_at) : null;

  return (
    <article className="flex flex-col gap-6 lg:gap-8">
      <div className="flex flex-col gap-4">
        {back}
        <header className="flex flex-col gap-2">
          <Eyebrow>Alert</Eyebrow>
          <Heading level="h1" className="sm:text-display">
            <Mono>{formatDateTime(alert.triggered_at)}</Mono>
          </Heading>
          <div className="flex flex-wrap items-center gap-2">
            <ResolutionChip resolution={alert.resolution} />
            {alert.is_test && <TestChip />}
          </div>
        </header>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-8">
        <Card as="section" aria-labelledby="summary-title">
          <CardHeader titleId="summary-title" eyebrow="Summary" title="What happened" />
          <CardBody className="flex flex-col gap-4">
            {alert.summary_text ? (
              <p className="text-medium text-ink">{alert.summary_text}</p>
            ) : (
              <p className="text-medium text-ink-2">A written summary isn&apos;t available for this alert yet.</p>
            )}

            <dl className="flex flex-col">
              <Fact label="Triggered">
                <Mono>{formatDateTime(alert.triggered_at)}</Mono>
              </Fact>
              <Fact label="Resolved">
                {alert.resolved_at ? (
                  <>
                    <Mono>{formatDateTime(alert.resolved_at)}</Mono>
                    {duration && <span className="text-small text-ink-2"> · {duration} later</span>}
                  </>
                ) : (
                  <span className="text-ink-2">Not resolved yet</span>
                )}
              </Fact>
              <Fact label="Outcome">{alert.resolution ? (RESOLUTION_LABELS[alert.resolution] ?? alert.resolution) : 'Open'}</Fact>
              {alert.resolution_method && <Fact label="Resolved by">{resolutionMethodLabel(alert.resolution_method)}</Fact>}
              <Fact label="Location">
                {link ? (
                  <span className="flex flex-col items-start gap-1">
                    <TextLink href={link} external>
                      Open in Maps
                    </TextLink>
                    <Mono className="text-small text-ink-2">
                      {alert.location_lat?.toFixed(5)}, {alert.location_lng?.toFixed(5)}
                    </Mono>
                  </span>
                ) : (
                  <span className="text-ink-2">Not available</span>
                )}
              </Fact>
              <Fact label="Reference">
                <Mono className="text-small break-all text-ink-2">{alert.id}</Mono>
              </Fact>
            </dl>
          </CardBody>
        </Card>

        <ConfidenceChart breakdown={alert.confidence_breakdown} />
      </div>

      <BeaconChain breakdown={alert.confidence_breakdown} />

      <Card as="section" aria-labelledby="dispatch-title">
        <CardHeader titleId="dispatch-title" eyebrow="Dispatch log" title="Who was notified" />
        <CardBody>
          <DispatchLog dispatches={alert.dispatches} />
        </CardBody>
      </Card>
    </article>
  );
}
