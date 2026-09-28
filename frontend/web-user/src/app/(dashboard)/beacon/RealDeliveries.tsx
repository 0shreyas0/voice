'use client';

import { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { api, errorMessage, type Alert, type BeaconDelivery } from '@/api';
import { replayRun } from '@/beacon/beaconSim';
import BeaconTimeline from '@/components/beacon/BeaconTimeline';
import StationScene from '@/components/beacon/StationScene';
import { useSimClock } from '@/components/beacon/useSimClock';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { cx } from '@/components/ui/cx';
import { formatDateTime } from '@/format';

function Replay({ delivery }: { delivery: BeaconDelivery }) {
  const { run, realHopSeconds } = useMemo(() => replayRun(delivery), [delivery]);
  const clock = useSimClock(run.duration);
  const startedAt = Date.parse(delivery.packet_created_at);
  useEffect(() => {
    clock.play(0);
  }, [run]);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8">
      <Card as="section" aria-labelledby="replay-title">
        <CardHeader
          titleId="replay-title"
          eyebrow="Replay"
          title={`${delivery.hop_count + 1} Bluetooth hop${delivery.hop_count === 0 ? '' : 's'}`}
          actions={<Chip tone="outline">Positions illustrative, timings real</Chip>}
        />
        <CardBody className="flex flex-col gap-4">
          <StationScene run={run} time={clock.time} cipherHex={null} showCipher={false} cancelled={false} label="Replay of a real delivery" />
          <div>
            <Button tone="secondary" startContent={<Play aria-hidden="true" className="size-4" />} onPress={() => clock.play(0)}>
              Replay
            </Button>
          </div>
        </CardBody>
      </Card>
      <Card as="section" aria-labelledby="replay-timeline-title">
        <CardHeader titleId="replay-timeline-title" eyebrow="What happened" title="Timeline" />
        <CardBody>
          <BeaconTimeline
            run={run}
            time={clock.time}
            startedAt={Number.isFinite(startedAt) ? startedAt : null}
            outcome={{ kind: 'replay' }}
            cancelled={false}
            hopSeconds={realHopSeconds}
          />
        </CardBody>
      </Card>
    </div>
  );
}

export default function RealDeliveries() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<BeaconDelivery | null>(null);

  useEffect(() => {
    api
      .listAlerts({ limit: 100 })
      .then((page) => {
        const beacon = page.items.filter((a) => a.confidence_breakdown?.source === 'beacon_link');
        setAlerts(beacon);
        if (beacon[0]) setSelected(beacon[0].id);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setDelivery(null);
    api
      .alertBeacon(selected)
      .then((rows) => setDelivery(rows.find((r) => r.packet_type === 'sos') ?? null))
      .catch((err) => setError(errorMessage(err)));
  }, [selected]);

  if (error) return <Notice tone="sand" title="Couldn't load deliveries">{error}</Notice>;
  if (!alerts) return <Loading label="Loading deliveries" rows={3} />;
  if (alerts.length === 0) {
    return (
      <Notice tone="neutral" title="No Beacon Link deliveries yet">
        Run the live demo once. It sends a real test packet, which shows up here as a test alert.
      </Notice>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="list" aria-label="Beacon Link alerts">
        {alerts.map((a) => (
          <button
            key={a.id}
            type="button"
            role="listitem"
            aria-pressed={selected === a.id}
            onClick={() => setSelected(a.id)}
            className={cx(
              'flex items-center gap-2 rounded-full border px-3 py-1.5 text-small transition-colors duration-200 ease-calm',
              selected === a.id ? 'border-route bg-route-soft text-ink' : 'border-hairline bg-surface text-ink-2 hover:bg-surface-muted',
            )}
          >
            <span className="font-mono">{formatDateTime(a.triggered_at)}</span>
            {a.is_test && <span className="text-ink-3">Test</span>}
          </button>
        ))}
      </div>
      {delivery ? <Replay delivery={delivery} /> : <Loading label="Loading hop path" rows={2} />}
    </div>
  );
}
