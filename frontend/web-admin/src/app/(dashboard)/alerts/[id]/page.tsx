'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft, MapPin } from 'lucide-react';
import { api, ApiError, errorMessage, type AdminAlertDetail } from '../../../../api';
import { useAuth } from '../../../../auth';
import { AuditTimeline } from '../../../../components/domain/AuditTimeline';
import { SeverityBadge, StatusBadge, TestChip } from '../../../../components/domain/Badges';
import { BeaconChain } from '../../../../components/domain/BeaconChain';
import { IncidentActions } from '../../../../components/domain/IncidentActions';
import { SensorBreakdown } from '../../../../components/domain/SensorBreakdown';
import { Facts } from '../../../../components/ui/Facts';
import { ExternalLink, TextLink } from '../../../../components/ui/Link';
import { Notice } from '../../../../components/ui/Notice';
import { Panel } from '../../../../components/ui/Panel';
import { Caption, Mono, PageHeader } from '../../../../components/ui/Text';
import { formatDateTime, formatRelative, mapsLink, RESOLUTION_LABELS } from '../../../../format';

function Back() {
  return (
    <TextLink href="/" className="inline-flex h-10 items-center gap-2 self-start text-base">
      <ArrowLeft size={16} strokeWidth={2} aria-hidden />
      Triage board
    </TextLink>
  );
}

export default function IncidentPage() {
  const { id } = useParams<{ id: string }>();
  const { session } = useAuth();
  const role = session?.admin.role;

  const [alert, setAlert] = useState<AdminAlertDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setAlert(await api.getAlert(id));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError && err.status === 404 ? 'Alert not found.' : errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    setAlert(null);
    load();
  }, [load]);

  if (loadError && !alert) {
    return (
      <>
        <Back />
        <Notice tone="caution">{loadError}</Notice>
      </>
    );
  }
  if (!alert) {
    return (
      <>
        <Back />
        <Caption>Loading…</Caption>
      </>
    );
  }

  const link = mapsLink(alert.location_lat, alert.location_lng);

  return (
    <>
      <Back />
      <PageHeader
        eyebrow="Incident"
        title={
          <>
            Alert <Mono>{alert.id.slice(0, 8)}</Mono>
          </>
        }
        description={
          <>
            Triggered {formatRelative(alert.triggered_at)} · <Mono>{formatDateTime(alert.triggered_at)}</Mono>
          </>
        }
        aside={
          <span className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={alert.severity} />
            <StatusBadge status={alert.status} />
            {alert.is_test && <TestChip />}
          </span>
        }
      />
      {loadError && <Notice tone="caution">Couldn’t reload this alert: {loadError}</Notice>}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Location" titleId="location-title">
            {link ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="flex items-center gap-3">
                  <MapPin size={20} strokeWidth={2} className="text-ink-2" aria-hidden />
                  <span className="flex flex-col">
                    <Mono className="text-xl font-medium text-ink">
                      {alert.location_lat}, {alert.location_lng}
                    </Mono>
                    <span className="text-sm text-ink-2">Latitude, longitude as reported with the alert</span>
                  </span>
                </span>
                <ExternalLink href={link} className="h-10 text-base">
                  Open in Google Maps
                </ExternalLink>
              </div>
            ) : (
              <Caption>No location was sent with this alert.</Caption>
            )}
          </Panel>

          <BeaconChain breakdown={alert.confidence_breakdown} />

          <Panel title="Sensor & confidence breakdown" titleId="signals-title">
            <SensorBreakdown breakdown={alert.confidence_breakdown} />
          </Panel>

          <Panel title="Record" titleId="record-title">
            <Facts
              items={[
                { label: 'Triggered', value: <Mono>{formatDateTime(alert.triggered_at)}</Mono> },
                { label: 'Received', value: <Mono>{formatDateTime(alert.received_at)}</Mono> },
                { label: 'Assigned to', value: alert.assigned_operator_email ?? <span className="text-ink-2">Unassigned</span> },
                {
                  label: 'User outcome',
                  value: alert.resolution ? (
                    <>
                      {RESOLUTION_LABELS[alert.resolution] ?? alert.resolution}
                      <span className="text-ink-2">
                        {' '}
                        · <Mono>{formatDateTime(alert.resolved_at)}</Mono>
                      </span>
                    </>
                  ) : (
                    <span className="text-ink-2">Not resolved on the user side</span>
                  ),
                },
                { label: 'Alert ID', value: <Mono className="break-all">{alert.id}</Mono> },
                { label: 'Source event', value: <Mono className="break-all">{alert.source_alert_event_id}</Mono> },
                { label: 'User', value: <Mono className="break-all">{alert.user_id}</Mono> },
              ]}
            />
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Actions" titleId="actions-title">
            <IncidentActions alert={alert} role={role} onChanged={load} />
          </Panel>

          <Panel
            title="Audit trail"
            titleId="audit-title"
            actions={<Caption>Oldest first · read-only</Caption>}
          >
            <AuditTimeline entries={alert.audit} />
          </Panel>
        </div>
      </div>
    </>
  );
}
