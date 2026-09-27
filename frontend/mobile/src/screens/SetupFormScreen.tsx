// G.11 fallback — plain setup form against the user REST endpoints.
// Collision checks are NOT done here: the backend decides and we show its `detail` verbatim.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError, type ApiClient, type Config, type Contact, type ContactRole, type Sensitivity } from '../api/client';
import { useMicSource } from '../audio/useMicSource';
import { Button, Card, CardSection, Chip, Field, Hairline, IconButton, Note, Row, Screen, Segmented, Text, ThemeToggle, useResponsive } from '../components/ui';
import { X } from '../components/ui/icons';
import { clearCalibration, loadCalibration, saveCalibration, type Calibration } from '../detection/calibrationStore';

const message = (e: unknown) => (e instanceof ApiError ? e.detail : String(e));

const CALM_SENTENCE = 'I am setting up my calm commute profile.';
const CAPTURE_MS = 8000;
const MIN_CAPTURE_MS = 5000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

const ROLES: { value: ContactRole; label: string }[] = [
  { value: 'primary', label: 'Primary' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'workplace', label: 'Workplace' },
  { value: 'other', label: 'Other' },
];

const LEVELS: { value: Sensitivity; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

function PhraseEditor({
  label,
  hint,
  masked,
  save,
}: {
  label: string;
  hint: string;
  masked: string | null | undefined;
  save: (phrase: string) => Promise<void>;
}) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  async function submit() {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await save(value);
      setValue('');
      setSaved(true);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardSection className="gap-3">
        <Row className="justify-between">
          <Text variant="h3">{label}</Text>
          <Text variant="mono">{masked ?? 'not set'}</Text>
        </Row>
        <Text variant="small">{hint}</Text>
        <Field
          label={`New ${label.toLowerCase()}`}
          value={value}
          onChangeText={setValue}
          onSubmitEditing={submit}
          error={error}
        />
        {saved ? <Note tone="accent">Saved.</Note> : null}
      </CardSection>
      <Button nested variant="secondary" title="Save" onPress={submit} busy={busy} disabled={!value.trim()} />
    </Card>
  );
}

/** Records ~8 s of the user's calm voice; sent with each walk so the server can build their baseline. */
function CalmVoiceCard() {
  const mic = useMicSource();
  const alive = useRef(true);
  const [calibration, setCalibration] = useState<Calibration | null>(loadCalibration);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      mic.stop().catch(() => {});
    };
  }, [mic]);

  async function record() {
    setError('');
    setRemaining(CAPTURE_MS / 1000);
    const amplitudeDb: number[] = [];
    const f0Hz: number[] = [];
    let pitched = false;
    let frameMs = 100;
    try {
      await mic.start();
      const endAt = Date.now() + CAPTURE_MS;
      while (alive.current && Date.now() < endAt) {
        setRemaining(Math.ceil((endAt - Date.now()) / 1000));
        await pause(250);
        const chunk = await mic.read();
        if (!chunk) break;
        frameMs = chunk.frameMs;
        const f0 = chunk.f0Hz?.length === chunk.amplitudeDb.length ? chunk.f0Hz : null;
        amplitudeDb.push(...chunk.amplitudeDb);
        f0Hz.push(...(f0 ?? chunk.amplitudeDb.map(() => 0)));
        if (f0) pitched = true;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    } finally {
      await mic.stop().catch(() => {});
      if (alive.current) setRemaining(null);
    }
    if (!alive.current) return;
    if (amplitudeDb.length * frameMs < MIN_CAPTURE_MS) {
      setError("Didn't catch enough audio. Check the microphone and try again.");
      return;
    }
    const c: Calibration = { amplitudeDb, f0Hz: pitched ? f0Hz : undefined, recordedAt: new Date().toISOString() };
    saveCalibration(c);
    setCalibration(c);
  }

  function clear() {
    clearCalibration();
    setCalibration(null);
  }

  const recording = remaining !== null;
  return (
    <Card>
      <CardSection className="gap-3">
        <Row className="justify-between">
          <Text variant="h3">Calm voice</Text>
          <Text variant="mono">{recording ? `${remaining}s` : calibration ? 'recorded' : 'not set'}</Text>
        </Row>
        <Text variant="small">Read this aloud in your normal voice, so check-ins compare against how you usually sound.</Text>
        <Text variant="body">{`“${CALM_SENTENCE}”`}</Text>
        {calibration ? (
          <Row className="justify-between">
            <Text variant="small" tone="ink-3">{`Last recorded ${when(calibration.recordedAt)}`}</Text>
            <Button variant="link" title="Clear" onPress={clear} disabled={recording} />
          </Row>
        ) : null}
        <Note tone="invalid">{error}</Note>
      </CardSection>
      <Button
        nested
        variant="secondary"
        title={recording ? 'Listening…' : calibration ? 'Record again' : 'Record 8 seconds'}
        onPress={record}
        disabled={recording}
      />
    </Card>
  );
}

function CircleCard({
  contacts,
  name,
  setName,
  phone,
  setPhone,
  role,
  setRole,
  contactBusy,
  contactError,
  addContact,
  removeContact,
  verifyingContact,
  setVerifyingContact,
  otpCode,
  setOtpCode,
  otpBusy,
  otpError,
  otpNotice,
  setOtpNotice,
  handleVerifyOtp,
  handleResendOtp,
}: {
  contacts: Contact[];
  name: string;
  setName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  role: ContactRole;
  setRole: (r: ContactRole) => void;
  contactBusy: boolean;
  contactError: string;
  addContact: () => Promise<void>;
  removeContact: (id: string) => Promise<void>;
  verifyingContact: Contact | null;
  setVerifyingContact: (c: Contact | null) => void;
  otpCode: string;
  setOtpCode: (v: string) => void;
  otpBusy: boolean;
  otpError: string;
  otpNotice: string;
  setOtpNotice: (v: string) => void;
  handleVerifyOtp: () => Promise<void>;
  handleResendOtp: () => Promise<void>;
}) {
  return (
    <Card>
      <CardSection className="gap-3">
        <Row className="justify-between items-center">
          <Text variant="h3">Circle</Text>
          <Text variant="mono">{`${contacts.length} ${contacts.length === 1 ? 'person' : 'people'}`}</Text>
        </Row>
        {contacts.length === 0 ? <Text variant="small">No one yet. Add someone you trust.</Text> : null}
        {contacts.map((c) => (
          <View key={c.id} className="gap-3">
            <Row className="gap-3 items-center">
              <View className="flex-1 gap-0.5">
                <Row className="items-center gap-2">
                  <Text variant="label">{c.name}</Text>
                  {c.is_verified ? (
                    <Chip label="Verified" tone="accent" />
                  ) : (
                    <Chip label="Unverified" tone="sand" />
                  )}
                </Row>
                <Text variant="mono">{c.phone}</Text>
              </View>
              {!c.is_verified ? (
                <Button
                  size="md"
                  variant="secondary"
                  title="Verify OTP"
                  onPress={() => {
                    setVerifyingContact(c);
                    if (c.debug_otp) setOtpCode(c.debug_otp);
                    setOtpNotice(`Enter the 6-digit code sent to ${c.phone}`);
                  }}
                />
              ) : null}
              <Chip label={ROLES.find((r) => r.value === c.role)?.label ?? 'Other'} />
              <IconButton icon={X} label={`Remove ${c.name}`} onPress={() => removeContact(c.id)} tone="ink-3" />
            </Row>
            <Hairline />
          </View>
        ))}

        {verifyingContact ? (
          <View className="p-3.5 rounded-xl bg-surface-muted border border-hairline-strong gap-2.5 my-1">
            <Row className="justify-between items-center">
              <Text variant="h3">{`Verify ${verifyingContact.name}`}</Text>
              <IconButton icon={X} label="Close" onPress={() => setVerifyingContact(null)} tone="ink-3" />
            </Row>
            <Text variant="small">
              {`Recipient receives a 6-digit confirmation code at ${verifyingContact.phone}. Enter it here to authorize emergency alerts.`}
            </Text>
            {otpNotice ? <Note tone="accent">{otpNotice}</Note> : null}
            <Field
              label="6-Digit Verification Code"
              value={otpCode}
              onChangeText={setOtpCode}
              keyboardType="number-pad"
              error={otpError}
              hint="Recipient must share this code to confirm consent"
            />
            <Row className="gap-2 pt-1">
              <Button
                className="flex-1"
                size="md"
                title="Confirm & Verify"
                onPress={handleVerifyOtp}
                busy={otpBusy}
                disabled={!otpCode.trim()}
              />
              <Button
                variant="secondary"
                size="md"
                title="Resend Code"
                onPress={handleResendOtp}
                busy={otpBusy}
              />
            </Row>
          </View>
        ) : null}

        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field
          label="Phone"
          hint="International format, e.g. +15555550100"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <Segmented options={ROLES} value={role} onChange={setRole} />
        <Note tone="invalid">{contactError}</Note>
      </CardSection>
      <Button
        nested
        title="Add to circle"
        onPress={addContact}
        busy={contactBusy}
        disabled={!name.trim() || !phone.trim()}
      />
    </Card>
  );
}

export function SetupFormScreen({
  api,
  notice,
  onDone,
}: {
  api: ApiClient;
  notice?: string;
  onDone: () => void;
}) {
  const [config, setConfig] = useState<Config | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadError, setLoadError] = useState('');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ContactRole>('primary');
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState('');
  const [sensitivityError, setSensitivityError] = useState('');

  const [verifyingContact, setVerifyingContact] = useState<Contact | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState('');
  const [otpNotice, setOtpNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [cfg, list] = await Promise.all([api.getConfig(), api.listContacts()]);
      setConfig(cfg);
      setContacts(list);
      setLoadError('');
    } catch (e) {
      setLoadError(message(e));
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function addContact() {
    setContactBusy(true);
    setContactError('');
    try {
      const created = await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      setName('');
      setPhone('');
      const updated = await api.listContacts();
      setContacts(updated);
      if (!created.is_verified) {
        setVerifyingContact(created);
        if (created.debug_otp) {
          setOtpCode(created.debug_otp);
          setOtpNotice(`Sandbox code: ${created.debug_otp}`);
        } else {
          setOtpNotice(`Verification SMS sent to ${created.phone}`);
        }
      }
    } catch (e) {
      setContactError(message(e));
    } finally {
      setContactBusy(false);
    }
  }

  async function handleVerifyOtp() {
    if (!verifyingContact || !otpCode.trim()) return;
    setOtpBusy(true);
    setOtpError('');
    try {
      const res = await api.verifyContactOtp(verifyingContact.id, otpCode.trim());
      if (res.verified) {
        setVerifyingContact(null);
        setOtpCode('');
        setOtpNotice('');
        setContacts(await api.listContacts());
      }
    } catch (e) {
      setOtpError(message(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleResendOtp() {
    if (!verifyingContact) return;
    setOtpBusy(true);
    setOtpError('');
    setOtpNotice('');
    try {
      const res = await api.sendContactOtp(verifyingContact.id);
      if (res.debug_otp) {
        setOtpCode(res.debug_otp);
        setOtpNotice(`Sandbox code: ${res.debug_otp}`);
      } else {
        setOtpNotice(`Verification SMS resent to ${verifyingContact.phone}`);
      }
    } catch (e) {
      setOtpError(message(e));
    } finally {
      setOtpBusy(false);
    }
  }

  async function removeContact(id: string) {
    setContactError('');
    try {
      await api.deleteContact(id);
      setContacts(await api.listContacts());
      if (verifyingContact?.id === id) {
        setVerifyingContact(null);
      }
    } catch (e) {
      setContactError(message(e));
    }
  }

  async function setSensitivity(level: Sensitivity) {
    setSensitivityError('');
    try {
      setConfig(await api.setSensitivity(level));
    } catch (e) {
      setSensitivityError(message(e));
    }
  }

  const { isDesktop } = useResponsive();

  if (isDesktop) {
    return (
      <Screen>
        <Row className="justify-between items-center pb-3 border-b border-hairline">
          <View className="gap-1">
            <Text variant="eyebrow">Setup</Text>
            <Text variant="h1">Your circle and words</Text>
          </View>
          <Row className="items-center gap-3">
            <ThemeToggle />
            <Button size="md" title="Done" onPress={onDone} />
          </Row>
        </Row>

        {notice ? <Text variant="body">{notice}</Text> : null}
        <Note tone="invalid">{loadError}</Note>

        <View className="flex-row items-start gap-8 w-full pt-2">
          {/* Left Column: Circle & Contacts */}
          <View className="flex-1 gap-4">
            <CircleCard
              contacts={contacts}
              name={name}
              setName={setName}
              phone={phone}
              setPhone={setPhone}
              role={role}
              setRole={setRole}
              contactBusy={contactBusy}
              contactError={contactError}
              addContact={addContact}
              removeContact={removeContact}
              verifyingContact={verifyingContact}
              setVerifyingContact={setVerifyingContact}
              otpCode={otpCode}
              setOtpCode={setOtpCode}
              otpBusy={otpBusy}
              otpError={otpError}
              otpNotice={otpNotice}
              setOtpNotice={setOtpNotice}
              handleVerifyOtp={handleVerifyOtp}
              handleResendOtp={handleResendOtp}
            />
          </View>

          {/* Right Column: Code Words & Sensitivity */}
          <View className="flex-1 gap-4">
            <PhraseEditor
              label="Code word"
              hint="Say it on a call and your circle is quietly told."
              masked={config?.codeword_masked}
              save={async (p) => setConfig(await api.setCodeword(p))}
            />
            <PhraseEditor
              label="Cancel word"
              hint="Say it during a check-in to call it off."
              masked={config?.cancelword_masked}
              save={async (p) => setConfig(await api.setCancelword(p))}
            />

            <Card>
              <CardSection className="gap-3">
                <Text variant="h3">Sensitivity</Text>
                <Text variant="small">Higher sensitivity checks in sooner but may raise more false alarms.</Text>
                <Segmented options={LEVELS} value={config?.sensitivity_level ?? null} onChange={setSensitivity} />
                <Note tone="invalid">{sensitivityError}</Note>
              </CardSection>
            </Card>
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Done" size="lg" onPress={onDone} />}>
      <Row className="justify-between items-start pt-2">
        <View className="gap-1">
          <Text variant="eyebrow">Setup</Text>
          <Text variant="h1">Your circle and words</Text>
        </View>
        <ThemeToggle />
      </Row>
      {notice ? <Text variant="body">{notice}</Text> : null}
      <Note tone="invalid">{loadError}</Note>

      <CircleCard
        contacts={contacts}
        name={name}
        setName={setName}
        phone={phone}
        setPhone={setPhone}
        role={role}
        setRole={setRole}
        contactBusy={contactBusy}
        contactError={contactError}
        addContact={addContact}
        removeContact={removeContact}
        verifyingContact={verifyingContact}
        setVerifyingContact={setVerifyingContact}
        otpCode={otpCode}
        setOtpCode={setOtpCode}
        otpBusy={otpBusy}
        otpError={otpError}
        otpNotice={otpNotice}
        setOtpNotice={setOtpNotice}
        handleVerifyOtp={handleVerifyOtp}
        handleResendOtp={handleResendOtp}
      />

      <PhraseEditor
        label="Code word"
        hint="Say it on a call and your circle is quietly told."
        masked={config?.codeword_masked}
        save={async (p) => setConfig(await api.setCodeword(p))}
      />
      <PhraseEditor
        label="Cancel word"
        hint="Say it during a check-in to call it off."
        masked={config?.cancelword_masked}
        save={async (p) => setConfig(await api.setCancelword(p))}
      />

      <Card>
        <CardSection className="gap-3">
          <Text variant="h3">Sensitivity</Text>
          <Text variant="small">Higher sensitivity checks in sooner but may raise more false alarms.</Text>
          <Segmented options={LEVELS} value={config?.sensitivity_level ?? null} onChange={setSensitivity} />
          <Note tone="invalid">{sensitivityError}</Note>
        </CardSection>
      </Card>

      <CalmVoiceCard />
    </Screen>
  );
}
