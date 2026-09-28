// Journey Hub: G.12 protected session + G.14 trigger / cancel / confirm + the manual "hold to notify".
// The backend decides triggers (fusion engine) and dispatches after the countdown; this screen only
// starts/stops protection ("Start walk" / "End walk"), runs the detection loop, lets the user cancel or
// confirm a pending alert, and sends the manual trigger when the anchor control is held.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { ApiError, isUnavailable, type ApiClient, type Config, type Contact, type SessionStart, type Status, type User } from '../api/client';
import { requestBeaconPermissions } from '../beacon/permissions';
import { getBeaconLink, setBeaconLocation, useBeaconStatus } from '../beacon/runtime';
import { notifyCircle } from '../api/notifyCircle';
import { useMicSource } from '../audio/useMicSource';
import {
  AmbientWave,
  CheckInCard,
  CodewordDetectionCard,
  ConfidenceBreakdownCard,
  ContactPills,
  GuardStatusChip,
  HoldToNotify,
  NotifiedCard,
  type LastCheck,
} from '../components/domain';
import { Button, Card, CardSection, IconButton, Note, Row, Screen, Text, ThemeToggle, useResponsive } from '../components/ui';
import { SlidersHorizontal } from '../components/ui/icons';
import { loadCalibration } from '../detection/calibrationStore';
import { createDetectionLoop, type AudioSource, type DetectionLoop } from '../detection/loop';
import { phraseInTranscript } from '../detection/phraseMatch';
import { startLocation } from '../location';
import { showOngoingProtectionNotification, dismissProtectionNotification } from '../notifications';
import { openWhatsAppAlert } from '../services/whatsappDispatch';
import { SafeHavenModule } from '../plugins/safe_havens';
import { useCurrentLocation } from '../useCurrentLocation';

function KeepAwake() {
  // Expo Go stops listening when the screen sleeps. Browsers may refuse the wake lock; don't throw on unmount then.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

const message = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));
const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/** Elapsed walk timer — ticks every second, renders in Bebas Neue. */
function WalkTimer({ startedAt }: { startedAt: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const elapsedSec = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
  const h = Math.floor(elapsedSec / 3600);
  const m = Math.floor((elapsedSec % 3600) / 60);
  const s = elapsedSec % 60;
  const label = h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;

  return <Text variant="timerLg">{label}</Text>;
}

type Pending = { alertId: string; dispatchAt: string | null };

type ServerBreakdown = {
  stress?: number;
  breathing?: number;
  silence_seconds?: number;
  score?: number;
  threshold?: number;
  indicators?: string[];
};

function DistressTelemetryView({
  lastCheck,
  recentTranscript,
  active,
  getTelemetry,
}: {
  lastCheck: LastCheck | null;
  recentTranscript: string;
  active: boolean;
  getTelemetry: () => { stress: number; silenceSeconds: number; pitchHz: number | null } | null;
}) {
  // Re-render at ~1Hz so the silence timer and telemetry-derived values keep ticking between server checks.
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);

  if (!active) return null;

  const b = lastCheck?.breakdown as ServerBreakdown | null | undefined;
  const live = getTelemetry();

  // Prefer live on-device telemetry (updates continuously) between server checks; fall back to the
  // last server-confirmed breakdown. Until a real numeric value exists for a metric, it stays
  // unavailable rather than showing a fake reassuring 0.
  const stressFrac = live ? live.stress : typeof b?.stress === 'number' ? b.stress : null;
  const silenceSec = live ? live.silenceSeconds : typeof b?.silence_seconds === 'number' ? b.silence_seconds : null;
  const breathingFrac = typeof b?.breathing === 'number' ? b.breathing : null;

  const stressPct = stressFrac !== null ? Math.round(stressFrac * 100) : null;
  const breathingPct = breathingFrac !== null ? Math.round(breathingFrac * 100) : null;
  const isStressAlert = stressPct !== null && stressPct >= 60;
  const isSilenceAlert = silenceSec !== null && silenceSec >= 10;
  const isBreathingIrregular = breathingFrac !== null && breathingFrac >= 0.6;

  return (
    <View className="gap-2.5 rounded-xl border border-hairline bg-surface-muted p-2.5">
      <Row className="justify-between items-center">
        <Row className="items-center gap-2">
          <View className="h-2 w-2 rounded-full bg-live" />
          <Text variant="eyebrow">Real-Time Acoustic Telemetry · Active</Text>
        </Row>
        <Text variant="mono" className="text-xs text-ink-3">
          {lastCheck ? `${Math.max(0, Math.round((Date.now() - lastCheck.at) / 1000))}s ago` : 'Analyzing audio...'}
        </Text>
      </Row>

      {/* Live Recognized Speech */}
      <View className="gap-1 rounded-lg border border-hairline bg-surface p-2">
        <Text variant="eyebrow">Continuous Speech Monitor</Text>
        <Text variant="small" className="text-ink">
          {recentTranscript ? `"${recentTranscript}"` : 'Listening to speech... Speak naturally or say your codeword.'}
        </Text>
      </View>

      {/* 3 Indicators */}
      <Row className="gap-2">
        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Vocal Stress</Text>
          <Text variant="timer" className={isStressAlert ? 'text-invalid' : 'text-ink'}>
            {stressPct !== null ? `${stressPct}%` : '—'}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">
            {stressPct !== null ? 'Goal: <60%' : 'Waiting for first reading'}
          </Text>
        </View>

        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Trailing Silence</Text>
          <Text variant="timer" className={isSilenceAlert ? 'text-invalid' : 'text-ink'}>
            {silenceSec !== null ? `${silenceSec.toFixed(1)}s` : '—'}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">
            {silenceSec !== null ? `Silence: ${silenceSec.toFixed(1)}s / 10s` : 'Waiting for first reading'}
          </Text>
        </View>

        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Breathing</Text>
          <Text variant="timer" className={isBreathingIrregular ? 'text-invalid' : 'text-ink'}>
            {breathingPct !== null ? (isBreathingIrregular ? 'IRR' : 'OK') : '—'}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">
            {breathingPct !== null ? `${breathingPct}%` : 'Waiting for first reading'}
          </Text>
        </View>
      </Row>

      {typeof b?.score === 'number' ? (
        <Row className="justify-between px-1">
          <Text variant="mono" className="text-xs text-ink-3">
            {`Fusion score: ${b.score} (threshold ${b.threshold})`}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">
            {b.indicators?.length ? `Indicators: ${b.indicators.join(', ')}` : 'Safe'}
          </Text>
        </Row>
      ) : null}
    </View>
  );
}

function SecurityPhraseCard({ codewordSet }: { codewordSet: boolean }) {
  return (
    <Card>
      <CardSection className="gap-2">
        <Row className="justify-between">
          <Text variant="eyebrow">Security phrase</Text>
        </Row>
        <Text variant="small" className={codewordSet ? 'text-ink' : 'text-ink-3'}>
          {codewordSet ? 'Code phrase: Active & armed' : 'Code phrase: Not set — add one in Settings'}
        </Text>
        <Text variant="small" tone="ink-3">
          Speak your codeword naturally on speakerphone to trigger a silent alert without touching your device.
          Speak your cancelword to call off an active check-in.
        </Text>
      </CardSection>
    </Card>
  );
}

export function SessionScreen({
  api,
  user,
  onEditSetup,
  onSignOut,
}: {
  api: ApiClient;
  user: User;
  onEditSetup: () => void;
  onSignOut: () => void;
}) {
  const mic = useMicSource();
  const loopRef = useRef<DetectionLoop | null>(null);
  const audioRef = useRef<AudioSource | null>(null);
  const statusSeq = useRef(0);
  const currentLocation = useCurrentLocation();
  const beacon = getBeaconLink(api, () => user.id);
  const beaconStatus = useBeaconStatus();

  useEffect(() => {
    setBeaconLocation(currentLocation);
  }, [currentLocation]);

  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loopError, setLoopError] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  // Local countdown after the code word was heard on-device while offline. Nothing is sent from here.
  const [offline, setOffline] = useState<{ dispatchAt: string; elapsed: boolean } | null>(null);
  const [resolving, setResolving] = useState(false);
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  // Driven by our own confirm result: after a confirm the backend resolves the alert, so /api/status
  // no longer reports it.
  const [notified, setNotified] = useState<{ alertId: string; at: number } | null>(null);
  const [notifying, setNotifying] = useState(false);
  const [holdError, setHoldError] = useState('');

  const [lastCheck, setLastCheck] = useState<LastCheck | null>(null);
  const [recentTranscript, setRecentTranscript] = useState('');
  const [config, setConfig] = useState<Config | null>(null);

  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeq.current; // only the newest response wins
    try {
      const s = await api.getStatus();
      if (seq !== statusSeq.current) return;
      setStatus(s);
      setStatusError('');
      setPending(s.pending_alert ? { alertId: s.pending_alert.alert_event_id, dispatchAt: s.pending_alert.dispatch_at } : null);
    } catch (e) {
      if (seq === statusSeq.current) setStatusError(message(e));
    }
  }, [api]);

  useEffect(() => {
    refreshStatus();
    const t = setInterval(refreshStatus, 3000);
    return () => clearInterval(t);
  }, [refreshStatus]);

  useEffect(() => {
    api
      .listContacts()
      .then(setContacts)
      .catch(() => setContacts([]));
  }, [api]);

  useEffect(() => {
    api
      .getConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, [api]);

  useEffect(() => () => loopRef.current?.stop(), []);

  useEffect(() => {
    if (!offline || offline.elapsed) return;
    const t = setTimeout(() => setOffline((o) => o && { ...o, elapsed: true }), Date.parse(offline.dispatchAt) - Date.now());
    return () => clearTimeout(t);
  }, [offline]);

  async function startBeaconSos(reason: 'codeword' | 'manual'): Promise<boolean> {
    if (!beacon) return false;
    const permission = await requestBeaconPermissions();
    if (!permission.granted) {
      setError('Bluetooth permission is needed for Beacon Link. You can allow it in Android settings.');
      return false;
    }
    try {
      await beacon.startSos(reason);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  }

  useEffect(() => {
    if (offline?.elapsed) startBeaconSos('codeword');
  }, [offline?.elapsed]);

  useEffect(() => {
    if (beaconStatus.broadcasting && status?.active_alert_id) beacon?.stopSos().catch(() => {});
  }, [beaconStatus.broadcasting, status?.active_alert_id]);

  async function startProtection() {
    setBusy(true);
    setError('');
    setLoopError('');
    setNote('');
    const calibration = loadCalibration();
    let started: SessionStart;
    try {
      started = await api.startSession(
        calibration ? { calibration_db: calibration.amplitudeDb, calibration_f0_hz: calibration.f0Hz } : undefined,
      );
    } catch (e) {
      setError(message(e));
      setBusy(false);
      return;
    }
    audioRef.current = mic;
    const location = startLocation();
    const loop: DetectionLoop = createDetectionLoop({
      source: mic,
      evaluate: api.evaluate,
      location,
      voicedDb: started.baseline?.voiced_db,
      phrases: started.keywords,
      onEvent: (e) => {
        switch (e.type) {
          case 'evaluated':
            setLastCheck({ at: Date.now(), breakdown: e.response.confidence_breakdown });
            if (e.response.transcript) {
              setRecentTranscript(e.response.transcript);
            }
            setLoopError('');
            setOffline(null); // the server has the transcript and decides from here
            break;
          case 'offline_trigger':
            setOffline({ dispatchAt: new Date(Date.now() + e.countdownSeconds * 1000).toISOString(), elapsed: false });
            break;
          case 'offline_cancelled':
            setOffline(null);
            setNote('Check-in cancelled.');
            break;
          case 'trigger':
            setPending({ alertId: e.alertId, dispatchAt: e.dispatchAt });
            refreshStatus();
            break;
          case 'cancelled':
            setPending(null);
            setNote('Check-in cancelled via voice (cancel word recognized).');
            refreshStatus();
            break;
          case 'error':
            setLoopError(message(e.error));
            break;
          case 'stopped':
            location.stop();
            setOffline(null);
            if (loopRef.current === loop) loopRef.current = null;
            setListening(false);
            if (e.reason === 'protection_inactive') setNote('Your walk was ended.');
            if (e.reason === 'source_failed') api.stopSession().catch(() => {}).finally(refreshStatus);
            else refreshStatus();
            break;
        }
      },
    });
    loopRef.current = loop;
    setListening(true);
    setBusy(false);
    loop.start();
    refreshStatus();
    showOngoingProtectionNotification().catch(() => {});
  }

  async function stopProtection() {
    setBusy(true);
    setError('');
    loopRef.current?.stop();
    dismissProtectionNotification().catch(() => {});
    try {
      await api.stopSession();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
    refreshStatus();
  }

  async function resolve(kind: 'cancel' | 'confirm') {
    if (!pending) return;
    setResolving(true);
    setError('');
    try {
      if (kind === 'cancel') {
        await api.cancelAlert(pending.alertId);
        loopRef.current?.reset(); // don't let the same audio re-trigger immediately
        setNote('Check-in cancelled.');
      } else {
        await api.confirmAlert(pending.alertId);
        setNotified({ alertId: pending.alertId, at: Date.now() });
        if (contacts && contacts.length > 0) {
          openWhatsAppAlert(contacts[0].phone, user?.name, currentLocation);
        }
      }
      setPending(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setResolving(false);
      refreshStatus();
    }
  }

  async function holdComplete() {
    setNotifying(true);
    setHoldError('');
    try {
      const res = await notifyCircle(api, { location: currentLocation });
      if (res.kind === 'notified') {
        setNotified({ alertId: res.alertId, at: Date.now() });
        setPending(null);
      } else {
        // Confirm didn't go through; the backend still sends at dispatch_at, so show the countdown.
        setPending({ alertId: res.alertId, dispatchAt: res.dispatchAt });
      }
    } catch (e) {
      if (isUnavailable(e) && (await startBeaconSos('manual'))) {
        setNote('No signal. Beacon Link is broadcasting your SOS to phones nearby.');
      } else {
        setHoldError(message(e));
      }
    } finally {
      setNotifying(false);
      refreshStatus();
    }
  }

  async function signOut() {
    if (listening || status?.protection_active) await stopProtection();
    onSignOut();
  }


  const getLevel = useCallback(() => audioRef.current?.level?.() ?? null, []);
  const getTelemetry = useCallback(() => (audioRef.current as any)?.telemetry?.() ?? null, []);

  const protectionOn = listening || !!status?.protection_active;
  const showCountdown = !!pending && !status?.active_alert_id;
  const showNotified = !showCountdown && (!!notified || !!status?.active_alert_id);
  const { isDesktop } = useResponsive();

  if (isDesktop) {
    return (
      <Screen>
        {listening && <KeepAwake />}

        {/* Top desktop header row */}
        <Row className="justify-between items-center pb-3 border-b border-hairline">
          <Row className="items-center gap-3">
            <Text variant="h2" className="tracking-tight">SilentSignal</Text>
            <GuardStatusChip active={protectionOn} />
          </Row>
          <Row className="items-center gap-3">
            <ThemeToggle />
            <IconButton icon={SlidersHorizontal} label="Setup" onPress={onEditSetup} />
            <Button variant="ghost" size="md" title="Sign out" onPress={signOut} />
          </Row>
        </Row>

        {/* Desktop 2-column layout */}
        <View className="flex-row items-start gap-8 w-full pt-2">
          {/* Left Column: Safety Controls, Active Status, Walk session, Emergency Trigger, Circle */}
          <View className="w-[440px] xl:w-[480px] shrink-0 gap-5">
            <View className="gap-1">
              <Text variant="display">{`Hey, ${firstName(user.name)}`}</Text>
              <Text variant="body">{protectionOn ? 'Your walk is on. Keep the app open.' : 'Where are you headed?'}</Text>
            </View>

            {showCountdown && pending ? (
              <CheckInCard
                dispatchAt={pending.dispatchAt}
                resolving={resolving}
                onCancel={() => resolve('cancel')}
                onSendNow={() => resolve('confirm')}
              />
            ) : null}

            {showNotified ? <NotifiedCard at={notified?.at ?? null} onDismiss={notified ? () => setNotified(null) : undefined} /> : null}

            {/* Walk Session Card */}
            <Card>
              <CardSection className="gap-3">
                <Row className="justify-between">
                  <Text variant="eyebrow">Walk session</Text>
                  {status?.protection_active && status.protection_started_at ? (
                    <WalkTimer startedAt={status.protection_started_at} />
                  ) : null}
                </Row>
                <AmbientWave active={listening} getLevel={getLevel} />
                <DistressTelemetryView
                  lastCheck={lastCheck}
                  recentTranscript={recentTranscript}
                  active={protectionOn}
                  getTelemetry={getTelemetry}
                />
                <Text variant="small">
                  {status?.protection_active
                    ? listening
                      ? 'Listening on this device.'
                      : 'On, but not listening on this device.'
                    : 'Start before you head out. Keep the app open and put calls on speaker.'}
                </Text>
                {status ? <Text variant="small" tone="ink-3">{`Sensitivity: ${status.sensitivity_level}`}</Text> : null}
              </CardSection>
              <Button
                nested
                size="lg"
                variant={protectionOn ? 'secondary' : 'primary'}
                title={protectionOn ? 'End walk' : 'Start walk'}
                onPress={protectionOn ? stopProtection : startProtection}
                busy={busy}
              />
              {error || loopError || statusError || note ? (
                <CardSection>
                  <Note tone="invalid">{error}</Note>
                  <Note tone="invalid">{loopError}</Note>
                  <Note tone="invalid">{statusError}</Note>
                  <Note>{note}</Note>
                </CardSection>
              ) : null}
            </Card>

            {/* Codeword Spotter & Action Protocol */}
            <CodewordDetectionCard
              codewordMasked={config?.codeword_masked ?? null}
              cancelwordMasked={config?.cancelword_masked ?? null}
              activeTranscript={recentTranscript}
              isGuarding={protectionOn}
              onOpenSetup={onEditSetup}
            />

            {/* Confidence Breakdown Card */}
            {lastCheck?.breakdown ? (
              <ConfidenceBreakdownCard
                breakdown={lastCheck.breakdown}
                title="Distress Acoustic Breakdown"
              />
            ) : null}

            {/* Emergency Action Card */}
            <Card>
              <CardSection className="gap-2">
                <Row className="justify-between">
                  <Text variant="eyebrow">Emergency dispatch</Text>
                  <Text variant="small" tone="ink-3">Hold 2s</Text>
                </Row>
                <Text variant="small">
                  Press and hold below to immediately send an emergency notification with your coordinates to your circle.
                </Text>
                {holdError ? <Note tone="invalid">{holdError}</Note> : null}
              </CardSection>
              <View className="p-2 pt-0">
                <HoldToNotify onComplete={holdComplete} busy={notifying} />
              </View>
            </Card>

            {/* Circle card */}
            <Card>
              <CardSection className="gap-3">
                <Row className="justify-between">
                  <Text variant="eyebrow">Emergency Circle</Text>
                  <Button variant="link" title="Edit" onPress={onEditSetup} />
                </Row>
                <ContactPills contacts={contacts} />
              </CardSection>
            </Card>
          </View>

          {/* Right Column: Panoramic Map & Safe Havens */}
          <View className="flex-1 gap-5">
            <SafeHavenModule userLocation={currentLocation} mapHeight="h-[460px]" />

            <Card className="p-4 bg-surface-muted border-hairline">
              <Text variant="eyebrow" className="mb-1">Commute Safety Guide</Text>
              <Text variant="small" className="text-ink-2 leading-relaxed">
                SilentSignal monitors audio passively for your configured codeword or distress signatures. Your location is shared with your trusted circle only if a check-in alert countdown reaches zero or if you manually hold the emergency anchor.
              </Text>
            </Card>
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <View className="gap-2">
          <Note tone="invalid">{holdError}</Note>
          <HoldToNotify onComplete={holdComplete} busy={notifying} />
        </View>
      }
    >
      {listening && <KeepAwake />}

      <Row className="justify-between items-center">
        <GuardStatusChip active={protectionOn} />
        <Row className="items-center gap-2">
          <ThemeToggle />
          <IconButton icon={SlidersHorizontal} label="Setup" onPress={onEditSetup} />
        </Row>
      </Row>

      <View className="gap-1">
        <Text variant="display">{`Hey, ${firstName(user.name)}`}</Text>
        <Text variant="body">{protectionOn ? 'Your walk is on. Keep the app open.' : 'Where are you headed?'}</Text>
      </View>

      {showCountdown && pending ? (
        <CheckInCard
          dispatchAt={pending.dispatchAt}
          resolving={resolving}
          onCancel={() => resolve('cancel')}
          onSendNow={() => resolve('confirm')}
        />
      ) : null}

      {offline && !showCountdown ? (
        offline.elapsed ? (
          <Note>{"No connection — your circle will be told as soon as you're back online."}</Note>
        ) : (
          <CheckInCard dispatchAt={offline.dispatchAt} resolving={false} onCancel={() => loopRef.current?.cancelOffline()} />
        )
      ) : null}

      {beaconStatus.broadcasting ? (
        <Card>
          <CardSection className="gap-3">
            <Text variant="h3">Beacon Link active</Text>
            <Text variant="small">
              Broadcasting your encrypted SOS to SilentSignal phones nearby. The first one with signal passes it to your circle.
            </Text>
            <Button
              title="I'm safe, stop"
              variant="secondary"
              onPress={() => {
                loopRef.current?.cancelOffline();
                setOffline(null);
                beacon?.cancelSos().catch(() => {});
              }}
            />
          </CardSection>
        </Card>
      ) : null}

      {showNotified ? <NotifiedCard at={notified?.at ?? null} onDismiss={notified ? () => setNotified(null) : undefined} /> : null}

      <SafeHavenModule userLocation={currentLocation} />

      <Card>
        <CardSection className="gap-3">
          <Row className="justify-between">
            <Text variant="eyebrow">Walk</Text>
            {status?.protection_active && status.protection_started_at ? (
              <WalkTimer startedAt={status.protection_started_at} />
            ) : null}
          </Row>
          <AmbientWave active={listening} getLevel={getLevel} />
          <DistressTelemetryView
            lastCheck={lastCheck}
            recentTranscript={recentTranscript}
            active={protectionOn}
            getTelemetry={getTelemetry}
          />
          <Text variant="small">
            {status?.protection_active
              ? listening
                ? 'Listening on this device.'
                : 'On, but not listening on this device.'
              : 'Start before you head out. Keep the app open and put calls on speaker.'}
          </Text>
          {status ? <Text variant="small" tone="ink-3">{`Sensitivity: ${status.sensitivity_level}`}</Text> : null}
        </CardSection>
        <Button
          nested
          size="lg"
          variant={protectionOn ? 'secondary' : 'primary'}
          title={protectionOn ? 'End walk' : 'Start walk'}
          onPress={protectionOn ? stopProtection : startProtection}
          busy={busy}
        />
        {error || loopError || statusError || note ? (
          <CardSection>
            <Note tone="invalid">{error}</Note>
            <Note tone="invalid">{loopError}</Note>
            <Note tone="invalid">{statusError}</Note>
            <Note>{note}</Note>
          </CardSection>
        ) : null}
      </Card>

      {/* Dedicated Codeword Detection & Action Protocol Card */}
      <CodewordDetectionCard
        codewordMasked={config?.codeword_masked ?? null}
        cancelwordMasked={config?.cancelword_masked ?? null}
        activeTranscript={recentTranscript}
        isGuarding={protectionOn}
        onOpenSetup={onEditSetup}
      />

      {/* Live Confidence Breakdown Card */}
      {lastCheck?.breakdown ? (
        <ConfidenceBreakdownCard
          breakdown={lastCheck.breakdown}
          title="Distress Acoustic Breakdown"
        />
      ) : null}

      <View className="gap-2">
        <Row className="justify-between">
          <Text variant="eyebrow">Circle</Text>
          <Button variant="link" title="Edit" onPress={onEditSetup} />
        </Row>
        <ContactPills contacts={contacts} />
      </View>

      <Button variant="link" title="Sign out" onPress={signOut} />
    </Screen>
  );
}

