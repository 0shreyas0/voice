// G.11 fallback — plain setup form against the user REST endpoints.
// Collision checks are NOT done here: the backend decides and we show its `detail` verbatim.
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { ApiError, type ApiClient, type Config, type Contact, type ContactRole, type Sensitivity } from '../api/client';
import { Button, Card, CardSection, Chip, Field, Hairline, IconButton, Note, Row, Screen, Segmented, Text, ThemeToggle, useResponsive } from '../components/ui';
import { X } from '../components/ui/icons';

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
            <Card>
              <CardSection className="gap-3">
                <Row className="justify-between">
                  <Text variant="h3">Circle</Text>
                  <Text variant="mono">{`${contacts.length} ${contacts.length === 1 ? 'person' : 'people'}`}</Text>
                </Row>
                {contacts.length === 0 ? <Text variant="small">No one yet. Add someone you trust.</Text> : null}
                {contacts.map((c) => (
                  <View key={c.id} className="gap-3">
                    <Row className="gap-3">
                      <View className="flex-1 gap-0.5">
                        <Text variant="label">{c.name}</Text>
                        <Text variant="mono">{c.phone}</Text>
                      </View>
                      <Chip label={ROLES.find((r) => r.value === c.role)?.label ?? 'Other'} />
                      <IconButton icon={X} label={`Remove ${c.name}`} onPress={() => removeContact(c.id)} tone="ink-3" />
                    </Row>
                    <Hairline />
                  </View>
                ))}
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

      <Card>
        <CardSection className="gap-3">
          <Row className="justify-between">
            <Text variant="h3">Circle</Text>
            <Text variant="mono">{`${contacts.length} ${contacts.length === 1 ? 'person' : 'people'}`}</Text>
          </Row>
          {contacts.length === 0 ? <Text variant="small">No one yet. Add someone you trust.</Text> : null}
          {contacts.map((c) => (
            <View key={c.id} className="gap-3">
              <Row className="gap-3">
                <View className="flex-1 gap-0.5">
                  <Text variant="label">{c.name}</Text>
                  <Text variant="mono">{c.phone}</Text>
                </View>
                <Chip label={ROLES.find((r) => r.value === c.role)?.label ?? 'Other'} />
                <IconButton icon={X} label={`Remove ${c.name}`} onPress={() => removeContact(c.id)} tone="ink-3" />
              </Row>
              <Hairline />
            </View>
          ))}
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
    </Screen>
  );
}
