// Journey Hub: G.12 protected session + G.14 trigger / cancel / confirm + the manual "hold to notify".
// The backend decides triggers (fusion engine) and dispatches after the countdown; this screen only
// starts/stops protection ("Start walk" / "End walk"), runs the detection loop, lets the user cancel or
// confirm a pending alert, and sends the manual trigger when the anchor control is held.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { ApiError, type ApiClient, type Contact, type SessionStart, type Status, type User } from '../api/client';
import { notifyCircle } from '../api/notifyCircle';
import { useMicSource } from '../audio/useMicSource';
import {
  AmbientWave,
  CheckInCard,
  ContactPills,
  DeveloperPanel,
  GuardStatusChip,
  HoldToNotify,
  NotifiedCard,
  type LastCheck,
} from '../components/domain';
import { Button, Card, CardSection, IconButton, Note, Row, Screen, Text, ThemeToggle, useResponsive } from '../components/ui';
import { SlidersHorizontal } from '../components/ui/icons';
import { loadCalibration } from '../detection/calibrationStore';
import { createFixtureSource, DEFAULT_MOCK_PHRASES } from '../detection/fixtureSource';
import { FIXTURES } from '../detection/fixtures';
import { createDetectionLoop, type AudioSource, type DetectionLoop } from '../detection/loop';
import { startLocation } from '../location';
import { SafeHavenModule } from '../plugins/safe_havens';
import { useCurrentLocation } from '../useCurrentLocation';

function KeepAwake() {
  // Expo Go stops listening when the screen sleeps. Browsers may refuse the wake lock; don't throw on unmount then.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

const message = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

type Pending = { alertId: string; dispatchAt: string | null };

function DistressTelemetryView({
  lastCheck,
  recentTranscript,
  active,
}: {
  lastCheck: LastCheck | null;
  recentTranscript: string;
  active: boolean;
}) {
  if (!active) return null;
  const b = lastCheck?.breakdown as {
    stress?: number;
    breathing?: number;
    silence_seconds?: number;
    score?: number;
    threshold?: number;
    indicators?: string[];
  } | null | undefined;

  const stressPct = Math.round(Number(b?.stress ?? 0) * 100);
  const silenceSec = Number(b?.silence_seconds ?? 0);
  const breathingPct = Math.round(Number(b?.breathing ?? 0) * 100);
  const isStressAlert = stressPct >= 60;
  const isSilenceAlert = silenceSec >= 10;
  const isBreathingAlert = breathingPct >= 60;

  return (
    <View className="gap-2.5 rounded-xl border border-hairline bg-surface-muted p-2.5">
      <Row className="justify-between items-center">
        <Row className="items-center gap-2">
          <View className="h-2 w-2 rounded-full bg-live" />
          <Text variant="eyebrow">Real-Time Acoustic Telemetry</Text>
        </Row>
        <Text variant="mono" className="text-xs text-ink-3">
          {lastCheck ? `${Math.max(0, Math.round((Date.now() - lastCheck.at) / 1000))}s ago` : 'Analyzing audio...'}
        </Text>
      </Row>

      {/* Live Recognized Speech */}
      <View className="gap-1 rounded-lg border border-hairline bg-surface p-2">
        <Text variant="eyebrow">Continuous Speech Monitor</Text>
        <Text variant="small" className="text-ink">
          {recentTranscript ? `"${recentTranscript}"` : 'Speak naturally or say your secret codeword.'}
        </Text>
      </View>

      {/* 3 Indicators */}
      <Row className="gap-2">
        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Vocal Stress</Text>
          <Text variant="monoStrong" className={isStressAlert ? 'text-invalid' : 'text-ink'}>
            {`${stressPct}%`}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">Goal: &lt;60%</Text>
        </View>

        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Trailing Silence</Text>
          <Text variant="monoStrong" className={isSilenceAlert ? 'text-invalid' : 'text-ink'}>
            {`${silenceSec}s`}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">Max: 10s</Text>
        </View>

        <View className="flex-1 gap-0.5 rounded-lg border border-hairline bg-surface p-2">
          <Text variant="eyebrow">Breathing</Text>
          <Text variant="monoStrong" className={isBreathingAlert ? 'text-invalid' : 'text-ink'}>
            {`${breathingPct}%`}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">Regular</Text>
        </View>
      </Row>

      {b?.score !== undefined ? (
        <Row className="justify-between px-1">
          <Text variant="mono" className="text-xs text-ink-3">
            {`Fusion score: ${b.score} (threshold ${b.threshold})`}
          </Text>
          <Text variant="mono" className="text-xs text-ink-3">
            {b.indicators?.length ? `Fired: ${b.indicators.join(', ')}` : 'Safe'}
          </Text>
        </Row>
      ) : null}
    </View>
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

  const [source, setSource] = useState('mic');
  const [phrases, setPhrases] = useState(DEFAULT_MOCK_PHRASES);
  const [lastCheck, setLastCheck] = useState<LastCheck | null>(null);
  const [recentTranscript, setRecentTranscript] = useState('');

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

  useEffect(() => () => loopRef.current?.stop(), []);

  useEffect(() => {
    if (!offline || offline.elapsed) return;
    const t = setTimeout(() => setOffline((o) => o && { ...o, elapsed: true }), Date.parse(offline.dispatchAt) - Date.now());
    return () => clearTimeout(t);
  }, [offline]);

  async function startProtection() {
    setBusy(true);
    setError('');
    setLoopError('');
    setNote('');
    const mock = FIXTURES.find((f) => f.fixture.name === source);
    // The calm-voice calibration describes the user's own voice, so it only goes with the real microphone.
    const calibration = mock ? null : loadCalibration();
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
    const audio = mock ? createFixtureSource(mock.fixture, { phrases }) : mic;
    audioRef.current = audio;
    const location = startLocation();
    const loop: DetectionLoop = createDetectionLoop({
      source: audio,
      evaluate: api.evaluate,
      location,
      voicedDb: mock ? undefined : started.baseline?.voiced_db,
      phrases: mock ? phrases : started.keywords,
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
            if (e.reason === 'exhausted') setNote('Mock audio finished. Your walk stays on until you end it.');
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
  }

  async function stopProtection() {
    setBusy(true);
    setError('');
    loopRef.current?.stop();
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
      setHoldError(message(e));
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
            <IconButton icon={SlidersHorizontal} label="Setup" onPress={onEditSetup} disabled={protectionOn} />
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
                    <Text variant="mono">{`since ${clock(status.protection_started_at)}`}</Text>
                  ) : null}
                </Row>
                <AmbientWave active={listening} getLevel={getLevel} />
                <DistressTelemetryView
                  lastCheck={lastCheck}
                  recentTranscript={recentTranscript}
                  active={protectionOn}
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
                  <Button variant="link" title="Edit" onPress={onEditSetup} disabled={protectionOn} />
                </Row>
                <ContactPills contacts={contacts} />
              </CardSection>
            </Card>

            {/* Developer simulation panel */}
            <DeveloperPanel
              source={source}
              onSourceChange={setSource}
              phrases={phrases}
              onPhrasesChange={setPhrases}
              listening={listening}
              lastCheck={lastCheck}
            />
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
          <IconButton icon={SlidersHorizontal} label="Setup" onPress={onEditSetup} disabled={protectionOn} />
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

      {showNotified ? <NotifiedCard at={notified?.at ?? null} onDismiss={notified ? () => setNotified(null) : undefined} /> : null}

      <SafeHavenModule userLocation={currentLocation} />

      <Card>
        <CardSection className="gap-3">
          <Row className="justify-between">
            <Text variant="eyebrow">Walk</Text>
            {status?.protection_active && status.protection_started_at ? (
              <Text variant="mono">{`since ${clock(status.protection_started_at)}`}</Text>
            ) : null}
          </Row>
          <AmbientWave active={listening} getLevel={getLevel} />
          <DistressTelemetryView
            lastCheck={lastCheck}
            recentTranscript={recentTranscript}
            active={protectionOn}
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

      <View className="gap-2">
        <Row className="justify-between">
          <Text variant="eyebrow">Circle</Text>
          <Button variant="link" title="Edit" onPress={onEditSetup} disabled={protectionOn} />
        </Row>
        <ContactPills contacts={contacts} />
      </View>

      <DeveloperPanel
        source={source}
        onSourceChange={setSource}
        phrases={phrases}
        onPhrasesChange={setPhrases}
        listening={listening}
        lastCheck={lastCheck}
      />

      <Button variant="link" title="Sign out" onPress={signOut} />
    </Screen>
  );
}
