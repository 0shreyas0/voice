'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import NextLink from 'next/link';
import { Eye, EyeOff, Play, RotateCcw, Shuffle } from 'lucide-react';
import { errorMessage } from '@/api';
import { useAuth } from '@/auth';
import { headerHopCount, hexPreview, relayPathFor, simulate, timelineAt } from '@/beacon/beaconSim';
import { cancelPacketFor, countTexts, prepareDemoPacket, uploadThroughRelays, type DemoPacket } from '@/beacon/demo';
import BeaconTimeline, { type DeliveryOutcome } from '@/components/beacon/BeaconTimeline';
import StationScene from '@/components/beacon/StationScene';
import { useSimClock } from '@/components/beacon/useSimClock';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { PageHeader } from '@/components/ui/page-header';
import { Tab, Tabs } from '@/components/ui/tabs';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import RealDeliveries from './RealDeliveries';

type Phase = 'idle' | 'preparing' | 'running' | 'delivered' | 'cancelled';

function LiveDemo() {
  const { session } = useAuth();
  const location = useCurrentLocation();
  const [helpers, setHelpers] = useState(5);
  const [speed, setSpeed] = useState(1);
  const [seed, setSeed] = useState(1);
  const run = useMemo(() => simulate(helpers, seed, speed), [helpers, seed, speed]);
  const clock = useSimClock(run.duration);
  const [phase, setPhase] = useState<Phase>('idle');
  const [showCipher, setShowCipher] = useState(false);
  const [demo, setDemo] = useState<DemoPacket | null>(null);
  const [prepError, setPrepError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<DeliveryOutcome | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const uploaded = useRef(false);
  const state = timelineAt(run, clock.time);
  const busy = phase === 'preparing' || phase === 'running';

  async function start() {
    clock.reset();
    uploaded.current = false;
    setOutcome(null);
    setPrepError(null);
    setDemo(null);
    setPhase('preparing');
    let packet: DemoPacket | null = null;
    if (session) {
      try {
        packet = await prepareDemoPacket(session.user.id, location);
      } catch (err) {
        setPrepError(errorMessage(err));
      }
    }
    setDemo(packet);
    setStartedAt(Date.now());
    setPhase('running');
    clock.play(0);
  }

  function resetDemo() {
    clock.reset();
    setPhase('idle');
    setOutcome(null);
    setDemo(null);
    setStartedAt(null);
  }

  async function imSafe() {
    clock.stop();
    setPhase('cancelled');
    if (!demo) {
      setOutcome({ kind: 'cancelled', detail: 'Cancelled before it reached anyone. Nothing was sent.' });
      return;
    }
    try {
      const res = await uploadThroughRelays(cancelPacketFor(demo), 0, []);
      setOutcome({
        kind: 'cancelled',
        detail: res.reason === 'already_dispatched'
          ? 'Too late to cancel: your circle had already been texted.'
          : 'Cancelled before it reached anyone. The server recorded your cancel, so this SOS can never fire.',
      });
    } catch (err) {
      setOutcome({ kind: 'cancelled', detail: `Cancelled on this phone. The cancel could not be sent yet: ${errorMessage(err)}` });
    }
  }

  useEffect(() => {
    if (phase !== 'running' || uploaded.current || state.internetAt === null) return;
    uploaded.current = true;
    if (!demo) {
      setOutcome({ kind: 'simulated', detail: prepError ?? 'Sign in to send a real test packet.' });
      return;
    }
    uploadThroughRelays(demo.packet, headerHopCount(run), relayPathFor(run, startedAt ?? Date.now()))
      .then(async (res) => {
        if (!res.accepted) {
          setOutcome({ kind: 'rejected', detail: res.reason });
          return;
        }
        if (res.reason === 'busy' || !res.alert_event_id) {
          setOutcome({ kind: 'busy' });
          return;
        }
        const texted = await countTexts(res.alert_event_id);
        setOutcome({ kind: 'delivered', alertId: res.alert_event_id, texted });
      })
      .catch((err) => setOutcome({ kind: 'rejected', detail: errorMessage(err) }));
  }, [phase, state.internetAt, demo, run, startedAt, prepError]);

  useEffect(() => {
    if (phase === 'running' && state.deliveredAt !== null) setPhase('delivered');
  }, [phase, state.deliveredAt]);

  const statusChip = phase === 'cancelled'
    ? <Chip tone="neutral">Cancelled</Chip>
    : phase === 'delivered'
      ? <Chip tone="accent">Delivered</Chip>
      : phase === 'running' && state.internetAt === null
        ? <Chip tone="route">No network, Beacon Link active</Chip>
        : phase === 'running'
          ? <Chip tone="accent">Reached internet</Chip>
          : <Chip tone="neutral">Ready</Chip>;
  const label = demo ? 'Simulated relay, real delivery' : 'Simulated relay';
  const cipherHex = demo ? hexPreview(demo.packet.slice(24)) : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-8">
      <Card as="section" aria-labelledby="scene-title">
        <CardHeader
          titleId="scene-title"
          eyebrow="Platform 2, no signal"
          title="Someone is following you underground"
          actions={<>{statusChip}<Chip tone="outline">{label}</Chip></>}
        />
        <CardBody className="flex flex-col gap-4">
          <StationScene run={run} time={clock.time} cipherHex={cipherHex} showCipher={showCipher} cancelled={phase === 'cancelled'} label={label} />
          <div className="flex flex-wrap items-center gap-3">
            {phase === 'idle' || phase === 'delivered' || phase === 'cancelled' ? (
              <Button tone="primary" startContent={<Play aria-hidden="true" className="size-4" />} onPress={start}>
                {phase === 'idle' ? 'Start Beacon Link' : 'Run again'}
              </Button>
            ) : (
              <Button tone="anchor" isDisabled={phase === 'preparing' || state.internetAt !== null} onPress={imSafe}>
                {state.internetAt !== null ? 'Already sent' : "I'm safe"}
              </Button>
            )}
            <Button tone="ghost" isDisabled={busy} startContent={<RotateCcw aria-hidden="true" className="size-4" />} onPress={resetDemo}>
              Reset
            </Button>
            <Button tone="ghost" isDisabled={busy} startContent={<Shuffle aria-hidden="true" className="size-4" />} onPress={() => setSeed((s) => s + 1)}>
              New layout
            </Button>
            <Button
              tone="route"
              aria-pressed={showCipher}
              startContent={showCipher ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
              isDisabled={!cipherHex}
              onPress={() => setShowCipher((v) => !v)}
            >
              What a relay sees
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-small text-ink-2">
            <label className="flex items-center gap-3">
              <span>Helpers nearby: <span className="font-mono text-ink">{helpers}</span></span>
              <input
                type="range" min={3} max={8} value={helpers} disabled={busy}
                onChange={(e) => setHelpers(Number(e.target.value))}
                className="accent-[var(--ss-accent)]"
              />
            </label>
            <div className="flex items-center gap-2" role="group" aria-label="Speed">
              {[1, 2].map((s) => (
                <Button key={s} size="sm" tone={speed === s ? 'secondary' : 'ghost'} isDisabled={busy} aria-pressed={speed === s} onPress={() => setSpeed(s)}>
                  {s}x
                </Button>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>

      <div className="flex flex-col gap-6">
        <Card as="section" aria-labelledby="timeline-title">
          <CardHeader titleId="timeline-title" eyebrow="What happens" title="Timeline" />
          <CardBody>
            <BeaconTimeline run={run} time={clock.time} startedAt={startedAt} outcome={outcome} cancelled={phase === 'cancelled'} />
            {outcome?.kind === 'delivered' && (
              <NextLink href={`/alerts/${outcome.alertId}`} className="mt-4 inline-block text-small font-medium text-route">
                Open the test alert
              </NextLink>
            )}
          </CardBody>
        </Card>

        <Card as="section" aria-labelledby="how-title">
          <CardHeader titleId="how-title" eyebrow="How it works" title="Private by design" />
          <CardBody className="flex flex-col gap-3 text-small text-ink-2">
            <p>Your SOS is sealed for SilentSignal&apos;s server and signed by your phone. Helpers carry it without seeing who sent it or where you are.</p>
            <p>It only works if phones nearby have SilentSignal with relaying turned on. Bluetooth reaches roughly 10 to 30 metres underground.</p>
            <p>This page simulates the phones. When the packet reaches internet, a real signed test packet goes to the server, so the ending is real.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export default function BeaconPage() {
  const [tab, setTab] = useState<'demo' | 'replay'>('demo');
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        eyebrow="Offline relay"
        title="Beacon Link"
        description="No signal? Your phone passes an encrypted SOS to nearby SilentSignal phones until one of them can reach the internet."
      />
      <div className="max-w-sm">
        <Tabs aria-label="Beacon Link views" selectedKey={tab} onSelectionChange={(key) => setTab(key as 'demo' | 'replay')}>
          <Tab key="demo" title="Live demo" />
          <Tab key="replay" title="Real deliveries" />
        </Tabs>
      </div>
      {tab === 'demo' ? <LiveDemo /> : <RealDeliveries />}
    </div>
  );
}
