// Circle tab — trusted contacts management on mobile.
// Supports: list, add (with OTP flow), edit name/role, delete.
import { useCallback, useEffect, useState } from 'react';
import { Alert as NativeAlert, Pressable, View } from 'react-native';
import { ApiError, type ApiClient, type Contact, type ContactRole } from '../api/client';
import {
  Button,
  Card,
  CardSection,
  Field,
  Hairline,
  Note,
  Row,
  Screen,
  Segmented,
  Text,
  useTokens,
} from '../components/ui';
import { BadgeCheck, Trash } from '../components/ui/icons';

const msg = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));

const ROLES: { value: ContactRole; label: string }[] = [
  { value: 'primary',   label: 'Primary' },
  { value: 'secondary', label: 'Secondary' },
  { value: 'workplace', label: 'Workplace' },
  { value: 'other',     label: 'Other' },
];

function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const clean = phone.replace(/^\+91/, '').replace(/\s+/g, '');
  if (clean.length === 10) return `${clean.slice(0, 5)} ${clean.slice(5)}`;
  return clean;
}

// ── Verification flow ─────────────────────────────────────────────────────────

function OtpFlow({
  contact,
  api,
  onVerified,
  onCancel,
}: {
  contact: Contact;
  api: ApiClient;
  onVerified: (c: Contact) => void;
  onCancel: () => void;
  }) {
  const [otp, setOtp] = useState(contact.debug_otp ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(!!contact.otp_sent || !!contact.debug_otp);
  const [debugOtp, setDebugOtp] = useState<string | null>(contact.debug_otp ?? null);

  async function send() {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.sendContactOtp(contact.id);
      setSent(true);
      if (res.debug_otp) setDebugOtp(res.debug_otp);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!otp.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await api.verifyContactOtp(contact.id, otp.trim());
      onVerified(res.contact);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardSection className="gap-3">
        <Text variant="label">Verify {contact.name}</Text>
        <Text variant="small" className="text-ink-2">
          We'll send a one-time code to confirm they consented.
        </Text>

        {debugOtp && (
          <Note>{`Dev mode — OTP: ${debugOtp}`}</Note>
        )}
        {err && <Note tone="invalid">{err}</Note>}

        {!sent ? (
          <Button variant="primary" title="Send verification code" onPress={send} busy={busy} />
        ) : (
          <>
            <Field
              label="6-digit code"
              value={otp}
              onChangeText={setOtp}
              placeholder="123456"
              keyboardType="number-pad"
              maxLength={6}
            />
            <Button variant="primary" title="Verify" onPress={verify} busy={busy} disabled={otp.length < 4} />
          </>
        )}
        <Button variant="ghost" title="Cancel" onPress={onCancel} />
      </CardSection>
    </Card>
  );
}

// ── Edit flow ─────────────────────────────────────────────────────────────────

function EditContactCard({
  contact,
  api,
  onSaved,
  onCancel,
}: {
  contact: Contact;
  api: ApiClient;
  onSaved: (c: Contact) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(contact.name);
  const [role, setRole] = useState<ContactRole>((contact.role as ContactRole) ?? 'primary');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save() {
    if (!name.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const updated = await api.updateContact(contact.id, { name: name.trim(), role });
      onSaved(updated);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardSection className="gap-3">
        <Text variant="label">Edit contact</Text>
        <Text variant="small" className="text-ink-3">
          Phone cannot be changed after enrollment.
        </Text>
        {err && <Note tone="invalid">{err}</Note>}
        <Field label="Full Name" value={name} onChangeText={setName} placeholder="Full name" autoCapitalize="words" />
        <Text variant="label" className="mb-0">Circle Tier</Text>
        <Segmented options={ROLES} value={role} onChange={setRole} />
        <Row className="gap-2">
          <View className="flex-1">
            <Button variant="primary" title="Save" onPress={save} busy={busy} disabled={!name.trim()} />
          </View>
          <View className="flex-1">
            <Button variant="secondary" title="Cancel" onPress={onCancel} />
          </View>
        </Row>
      </CardSection>
    </Card>
  );
}

// ── Contact row ───────────────────────────────────────────────────────────────

function ContactRow({
  contact,
  onEdit,
  onVerify,
  onDelete,
}: {
  contact: Contact;
  onEdit: () => void;
  onVerify: () => void;
  onDelete: () => void;
}) {
  const tokens = useTokens();

  return (
    <View className="py-3">
      <Row className="justify-between">
        <View className="flex-1 gap-0.5">
          <Row className="gap-2 flex-wrap">
            <Text variant="body" className="font-semibold">{contact.name}</Text>
            {contact.is_verified ? (
              <BadgeCheck size={14} color={tokens.accent} />
            ) : null}
          </Row>
          <Text variant="small" className="text-ink-3 font-mono">{formatPhone(contact.phone)}</Text>
          <Text variant="small" className="text-ink-2 capitalize">{contact.role ?? 'other'}</Text>
        </View>
        <Row className="gap-1 shrink-0">
          {!contact.is_verified && (
            <Button variant="link" title="Verify" onPress={onVerify} />
          )}
          <Button variant="link" title="Edit" onPress={onEdit} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${contact.name}`}
            onPress={onDelete}
            className="p-1"
          >
            <Trash size={16} color={tokens['ink-3']} />
          </Pressable>
        </Row>
      </Row>
    </View>
  );
}

// ── Add form ──────────────────────────────────────────────────────────────────

function AddContactCard({ api, onAdded }: { api: ApiClient; onAdded: (c: Contact) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ContactRole>('primary');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function add() {
    if (!name.trim() || !phone.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const c = await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      onAdded(c);
      setName('');
      setPhone('');
      setOpen(false);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button
        variant="secondary"
        title="+ Add contact"
        onPress={() => setOpen(true)}
      />
    );
  }

  return (
    <Card>
      <CardSection className="gap-3">
        <Text variant="label">New trusted contact</Text>
        <Text variant="small" className="text-ink-2">
          A 6-digit verification code will be sent to confirm their consent.
        </Text>
        {err && <Note tone="invalid">{err}</Note>}
        <Field label="Full Name" value={name} onChangeText={setName} placeholder="e.g. Priya Sharma" autoCapitalize="words" />
        <Field
          label="Mobile Number"
          value={phone}
          onChangeText={setPhone}
          placeholder="e.g. 98765 43210"
          keyboardType="phone-pad"
        />
        <Text variant="label" className="mb-0">Circle Tier</Text>
        <Segmented options={ROLES} value={role} onChange={setRole} />
        <Button variant="primary" title="Enroll contact" onPress={add} busy={busy} disabled={!name.trim() || !phone.trim()} />
        <Button variant="ghost" title="Cancel" onPress={() => setOpen(false)} />
      </CardSection>
    </Card>
  );
}

// ── Main screen ───────────────────────────────────────────────────────────────

export function ContactsScreen({ api }: { api: ApiClient }) {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const load = useCallback(() => {
    api.listContacts()
      .then((rows) => { setContacts(rows); setLoadErr(null); })
      .catch((e) => setLoadErr(msg(e)));
  }, [api]);

  useEffect(load, [load]);

  function handleAdded(c: Contact) {
    load();
    setVerifyingId(c.id);
  }

  function handleDelete(c: Contact) {
    NativeAlert.alert(
      `Remove ${c.name}?`,
      'They will no longer receive alerts. You can re-add them later.',
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteContact(c.id);
              setContacts((prev) => prev?.filter((x) => x.id !== c.id) ?? null);
            } catch (e) {
              NativeAlert.alert('Error', msg(e));
            }
          },
        },
      ],
    );
  }

  function handleVerified(updated: Contact) {
    setContacts((prev) => prev?.map((c) => (c.id === updated.id ? updated : c)) ?? null);
    setVerifyingId(null);
  }

  function handleSaved(updated: Contact) {
    setContacts((prev) => prev?.map((c) => (c.id === updated.id ? updated : c)) ?? null);
    setEditingId(null);
  }

  return (
    <Screen>
      {/* Header */}
      <View className="gap-1 pb-2">
        <Text variant="h1">Emergency Circle</Text>
        <Text variant="body" className="text-ink-2">
          Only notified when an alert fires. Never otherwise.
        </Text>
      </View>

      {loadErr && <Note tone="invalid">{loadErr}</Note>}

      {contacts === null && !loadErr && (
        <Note>Loading contacts…</Note>
      )}

      {/* Contact list */}
      {contacts && contacts.length > 0 && (
        <Card>
          <CardSection>
            {contacts.map((c, i) => {
              if (verifyingId === c.id) {
                return (
                  <View key={c.id}>
                    <OtpFlow
                      contact={c}
                      api={api}
                      onVerified={handleVerified}
                      onCancel={() => setVerifyingId(null)}
                    />
                    {i < contacts.length - 1 && <Hairline className="my-1" />}
                  </View>
                );
              }
              if (editingId === c.id) {
                return (
                  <View key={c.id}>
                    <EditContactCard
                      contact={c}
                      api={api}
                      onSaved={handleSaved}
                      onCancel={() => setEditingId(null)}
                    />
                    {i < contacts.length - 1 && <Hairline className="my-1" />}
                  </View>
                );
              }
              return (
                <View key={c.id}>
                  <ContactRow
                    contact={c}
                    onEdit={() => { setEditingId(c.id); setVerifyingId(null); }}
                    onVerify={() => { setVerifyingId(c.id); setEditingId(null); }}
                    onDelete={() => handleDelete(c)}
                  />
                  {i < contacts.length - 1 && <Hairline />}
                </View>
              );
            })}
          </CardSection>
        </Card>
      )}

      {contacts && contacts.length === 0 && (
        <Card>
          <CardSection>
            <Text variant="body" className="text-ink-2 text-center py-4">
              No contacts yet. Add at least one trusted person below.
            </Text>
          </CardSection>
        </Card>
      )}

      {/* Add form */}
      <AddContactCard api={api} onAdded={handleAdded} />

      {/* Role explainer */}
      <Card>
        <CardSection>
          <Text variant="label">Role-Tailored Dispatch</Text>
          <Text variant="small" className="text-ink-2 leading-relaxed">
            Primary contacts get urgent alerts with your exact GPS pin. Workplace contacts get a professional notice without personal distress language. If the AI is unavailable, a fixed fallback template is sent instantly.
          </Text>
        </CardSection>
      </Card>
    </Screen>
  );
}
