'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, type AdminAlert } from '../../api';
import { AlertTriageTable } from '../../components/domain/AlertTriageTable';
import { SeverityLegend } from '../../components/domain/Badges';
import { KpiRow, KpiTile } from '../../components/domain/KpiTile';
import { Toggle } from '../../components/ui/Field';
import { LiveDot } from '../../components/ui/LiveDot';
import { Notice } from '../../components/ui/Notice';
import { Panel } from '../../components/ui/Panel';
import { Caption, Mono, PageHeader } from '../../components/ui/Text';

const POLL_MS = 5000;

export default function TriageBoardPage() {
  const [alerts, setAlerts] = useState<AdminAlert[] | null>(null);
  const [showTest, setShowTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  // Poll every 5 s; the next request is scheduled only after the previous one settles (no overlap).
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        // Max page size: closed alerts are filtered client-side, so a small page could hide older open ones.
        const rows = await api.listAlerts({ include_test: showTest, limit: 500 });
        if (cancelled) return;
        setAlerts(rows);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) timer = window.setTimeout(load, POLL_MS);
      }
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showTest]);

  const active = (alerts ?? []).filter((a) => a.status !== 'closed');
  const count = (pred: (a: AdminAlert) => boolean) => (alerts ? active.filter(pred).length : null);

  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Active triage"
        description="Every alert that isn’t closed, newest first."
        aside={
          <>
            <span className="flex items-center gap-2 text-sm text-ink-2" aria-live="off">
              <LiveDot active={!!updatedAt && !error} />
              {updatedAt ? (
                <span>
                  Live, every 5 s · updated <Mono>{updatedAt.toLocaleTimeString()}</Mono>
                </span>
              ) : (
                'Loading…'
              )}
            </span>
            <Toggle isSelected={showTest} onValueChange={setShowTest}>
              Include test alerts
            </Toggle>
          </>
        }
      />

      {error && <Notice tone="caution">Couldn’t refresh alerts: {error}</Notice>}

      <KpiRow label="Summary">
        <KpiTile label="Active" value={count(() => true)} hint="Not closed" />
        <KpiTile label="Awaiting acknowledgement" value={count((a) => a.status === 'new' || a.status === 'assigned')} hint="New or assigned" />
        <KpiTile label="Escalated" value={count((a) => a.status === 'escalated')} hint="Status escalated" />
        <KpiTile label="High severity" value={count((a) => a.severity === 'high')} hint="Among active" />
        <KpiTile label="Unassigned" value={count((a) => a.assigned_operator_id === null)} hint="No operator yet" />
      </KpiRow>

      <Panel
        title="Open alerts"
        titleId="open-alerts-title"
        actions={alerts && <Caption>{active.length.toLocaleString()} shown</Caption>}
        flush
      >
        {alerts ? (
          <AlertTriageTable alerts={active} />
        ) : (
          <Caption className="p-4">{error ? 'No alert data yet.' : 'Loading…'}</Caption>
        )}
        <div className="flex flex-col gap-2 border-t border-hairline px-4 py-3">
          <SeverityLegend />
          <Caption>
            Score is the fusion score / that user&rsquo;s trigger threshold, from the alert&rsquo;s confidence breakdown.
          </Caption>
        </div>
      </Panel>
    </>
  );
}
