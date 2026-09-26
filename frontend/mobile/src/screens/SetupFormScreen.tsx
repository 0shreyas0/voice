// G.11 fallback — plain setup form against the user REST endpoints.
// Collision checks are NOT done here: the backend decides and we show its `detail` verbatim.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, type ApiClient, type Config, type Contact, type ContactRole, type Sensitivity } from '../api/client';
import { Body, Button, Card, ErrorText, Field, Heading, Muted, Row, Screen, Segmented, Title } from '../ui';

const message = (e: unknown) => (e instanceof ApiError ? e.detail : String(e));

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
  masked,
  save,
}: {
  label: string;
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
      <Heading>{label}</Heading>
      <Muted>Current: {masked ?? 'not set'}</Muted>
      <Field label={`New ${label.toLowerCase()}`} value={value} onChangeText={setValue} onSubmitEditing={submit} />
      <ErrorText>{error}</ErrorText>
      {saved && <Muted>Saved.</Muted>}
      <Button title="Save" onPress={submit} busy={busy} disabled={!value.trim()} />
    </Card>
  );
}

export function SetupFormScreen({
  api,
  notice,
  onDone,
  onOpenChat,
}: {
  api: ApiClient;
  notice?: string;
  onDone: () => void;
  onOpenChat: () => void;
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
      await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      setName('');
      setPhone('');
      setContacts(await api.listContacts());
    } catch (e) {
      setContactError(message(e));
    } finally {
      setContactBusy(false);
    }
  }

  async function removeContact(id: string) {
    setContactError('');
    try {
      await api.deleteContact(id);
      setContacts(await api.listContacts());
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

  return (
    <Screen>
      <Title>Setup</Title>
      {notice ? <Body>{notice}</Body> : null}
      <ErrorText>{loadError}</ErrorText>

      <Card>
        <Heading>Trusted contacts</Heading>
        {contacts.length === 0 && <Muted>No contacts yet.</Muted>}
        {contacts.map((c) => (
          <Row key={c.id}>
            <Body>
              {c.name} · {c.phone} · {c.role ?? 'other'}
            </Body>
            <Button variant="link" title="Remove" onPress={() => removeContact(c.id)} />
          </Row>
        ))}
        <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
        <Field label="Phone (e.g. +15555550100)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Segmented options={ROLES} value={role} onChange={setRole} />
        <ErrorText>{contactError}</ErrorText>
        <Button title="Add contact" onPress={addContact} busy={contactBusy} disabled={!name.trim() || !phone.trim()} />
      </Card>

      <PhraseEditor
        label="Code word"
        masked={config?.codeword_masked}
        save={async (p) => setConfig(await api.setCodeword(p))}
      />
      <PhraseEditor
        label="Cancel word"
        masked={config?.cancelword_masked}
        save={async (p) => setConfig(await api.setCancelword(p))}
      />

      <Card>
        <Heading>Sensitivity</Heading>
        <Muted>Higher sensitivity alerts sooner but may raise more false alarms.</Muted>
        <Segmented options={LEVELS} value={config?.sensitivity_level ?? null} onChange={setSensitivity} />
        <ErrorText>{sensitivityError}</ErrorText>
      </Card>

      <Row>
        <Button title="Done" onPress={onDone} />
        <Button variant="secondary" title="Chat with the setup assistant" onPress={onOpenChat} />
      </Row>
    </Screen>
  );
}
