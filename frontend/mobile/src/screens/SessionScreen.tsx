// G.12 protected session + G.14 trigger / cancel / confirm.
// The backend decides triggers (fusion engine) and dispatches after the countdown; this screen only
// starts/stops protection, runs the detection loop, and lets the user cancel or confirm a pending alert.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { ApiError, type ApiClient, type Status, type User } from '../api/client';
import { micTranscriptSupported, useMicSource } from '../audio/useMicSource';
import { createFixtureSource, DEFAULT_MOCK_PHRASES } from '../detection/fixtureSource';
import { FIXTURES } from '../detection/fixtures';
import { createDetectionLoop, type DetectionLoop } from '../detection/loop';
import { startLocation } from '../location';
import { Body, Button, Card, ErrorText, Field, Heading, Muted, Row, Screen, Segmented, Title } from '../ui';

function KeepAwake() {
  // Expo Go stops listening when the screen sleeps. Browsers may refuse the wake lock; don't throw on unmount then.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

const message = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const SOURCE_OPTIONS = [
  { value: 'mic', label: 'Microphone' },
  ...FIXTURES.map((f) => ({ value: f.fixture.name, label: `Mock: ${f.label}` })),
];

type Pending = { alertId: string; dispatchAt: string | null };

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
  const statusSeq = useRef(0);

  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loopError, setLoopError] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [resolving, setResolving] = useState(false);
  const [, setTick] = useState(0); // re-render the countdown every 500 ms

  const [source, setSource] = useState('mic');
  const [showSource, setShowSource] = useState(false);
  const [phrases, setPhrases] = useState(DEFAULT_MOCK_PHRASES);
  const [lastCheck, setLastCheck] = useState<{ at: number; breakdown: Record<string, unknown> | null } | null>(null);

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
    if (!pending) return;
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [pending]);

  useEffect(() => () => loopRef.current?.stop(), []);

  async function startProtection() {
    setBusy(true);
    setError('');
    setLoopError('');
    setNote('');
    try {
      await api.startSession();
    } catch (e) {
      setError(message(e));
      setBusy(false);
      return;
    }
    const mock = FIXTURES.find((f) => f.fixture.name === source);
    const audio = mock ? createFixtureSource(mock.fixture, { phrases }) : mic;
    const location = startLocation();
    const loop: DetectionLoop = createDetectionLoop({
      source: audio,
      evaluate: api.evaluate,
      location,
      onEvent: (e) => {
        switch (e.type) {
          case 'evaluated':
            setLastCheck({ at: Date.now(), breakdown: e.response.confidence_breakdown });
            setLoopError('');
            break;
          case 'trigger':
            setPending({ alertId: e.alertId, dispatchAt: e.dispatchAt });
            refreshStatus();
            break;
          case 'cancelled':
            setPending(null);
            setNote('Check-in cancelled.');
            refreshStatus();
            break;
          case 'error':
            setLoopError(message(e.error));
            break;
          case 'stopped':
            location.stop();
            if (loopRef.current === loop) loopRef.current = null;
            setListening(false);
            if (e.reason === 'exhausted') setNote('Mock audio finished. Protection stays on until you stop it.');
            if (e.reason === 'protection_inactive') setNote('Protection was turned off.');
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
        setNote('Okay. Your trusted contacts are being notified.');
      }
      setPending(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setResolving(false);
      refreshStatus();
    }
  }

  async function signOut() {
    if (listening || status?.protection_active) await stopProtection();
    onSignOut();
  }

  const protectionOn = listening || !!status?.protection_active;
  const showCountdown = !!pending && !status?.active_alert_id;
  const remaining =
    pending?.dispatchAt != null ? Math.max(0, Math.ceil((Date.parse(pending.dispatchAt) - Date.now()) / 1000)) : null;
  const mock = FIXTURES.find((f) => f.fixture.name === source);
  const mockUsesPhrases = !!mock?.fixture.transcripts.some((t) => /\{(codeword|cancelword)\}/.test(t.text));
  const b = lastCheck?.breakdown as { score?: number; threshold?: number; indicators?: string[] } | null | undefined;

  return (
    <Screen>
      {listening && <KeepAwake />}
      <Title>SilentSignal</Title>
      <Muted>Signed in as {user.name}</Muted>

      {showCountdown && (
        <Card>
          <Heading>Check-in</Heading>
          <Body>
            {remaining === null
              ? 'Your trusted contacts will be notified shortly.'
              : remaining > 0
                ? `Your trusted contacts will be notified in ${mmss(remaining)}.`
                : 'Notifying your trusted contacts…'}
          </Body>
          <Button title="I'm OK — cancel" onPress={() => resolve('cancel')} busy={resolving} />
          <Button variant="secondary" title="Send help now" onPress={() => resolve('confirm')} disabled={resolving} />
          <Muted>Saying your cancel word also cancels it.</Muted>
        </Card>
      )}

      {!!status?.active_alert_id && (
        <Card>
          <Heading>Your trusted contacts have been notified.</Heading>
          <Muted>They received a message with the time and your location, if available.</Muted>
        </Card>
      )}

      <Card>
        <Heading>{protectionOn ? 'Protection is on' : 'Protection is off'}</Heading>
        <Muted>
          {status?.protection_active && status.protection_started_at
            ? `Since ${clock(status.protection_started_at)}${listening ? ' · listening on this device' : ' · not listening on this device'}`
            : 'Start protection before a call or situation where you might need help. Keep the app open; put calls on speaker.'}
        </Muted>
        {status && <Muted>Sensitivity: {status.sensitivity_level}</Muted>}
        <Button
          title={protectionOn ? 'Stop protection' : 'Start protection'}
          onPress={protectionOn ? stopProtection : startProtection}
          busy={busy}
        />
        <ErrorText>{error}</ErrorText>
        <ErrorText>{loopError}</ErrorText>
        <ErrorText>{statusError}</ErrorText>
        {note ? <Muted>{note}</Muted> : null}
      </Card>

      <Card>
        <Button
          variant="link"
          title={`Audio source: ${SOURCE_OPTIONS.find((o) => o.value === source)?.label} ${showSource ? '▾' : '▸'}`}
          onPress={() => setShowSource(!showSource)}
        />
        {showSource && (
          <>
            <Segmented options={SOURCE_OPTIONS} value={source} onChange={setSource} disabled={listening} />
            {!mock ? (
              <Muted>
                {Platform.OS === 'web'
                  ? micTranscriptSupported
                    ? 'Listens to sound levels and, via the browser, to spoken words (for your code and cancel words).'
                    : 'This browser has no speech recognition, so only sound levels are used. Code/cancel words need Chrome/Edge or mock audio.'
                  : 'Listens to sound levels only. Expo Go has no speech-to-text, so code/cancel words are not heard here; try them in the web build or with mock audio.'}
              </Muted>
            ) : (
              <>
                <Muted>{mock.fixture.description}</Muted>
                {mockUsesPhrases && (
                  <>
                    <Muted>Enter the words you configured (the app only ever sees them masked).</Muted>
                    <Field
                      label="Code word to replay"
                      value={phrases.codeword}
                      editable={!listening}
                      onChangeText={(codeword) => setPhrases({ ...phrases, codeword })}
                    />
                    <Field
                      label="Cancel word to replay"
                      value={phrases.cancelword}
                      editable={!listening}
                      onChangeText={(cancelword) => setPhrases({ ...phrases, cancelword })}
                    />
                  </>
                )}
              </>
            )}
            {lastCheck && (
              <Muted>
                Last check {new Date(lastCheck.at).toLocaleTimeString()}: score {b?.score ?? '–'} / {b?.threshold ?? '–'} ·
                indicators: {b?.indicators?.length ? b.indicators.join(', ') : 'none'}
              </Muted>
            )}
          </>
        )}
      </Card>

      <Row>
        <Button variant="link" title="Setup" onPress={onEditSetup} disabled={protectionOn} />
        <Button variant="link" title="Sign out" onPress={signOut} />
      </Row>
    </Screen>
  );
}
