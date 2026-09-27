'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Send, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { api, errorMessage, type Contact, type ContactRole } from '@/api';
import ContactTierBadge, { CONTACT_TIERS } from '@/components/domain/ContactTierBadge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Loading } from '@/components/ui/loading';
import { ConfirmModal } from '@/components/ui/modal';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { RadioGroup, RadioPill } from '@/components/ui/radio';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/table';
import { Mono } from '@/components/ui/text';

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ContactRole>('primary');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Testing dispatch
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // Deletion modal
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .listContacts()
      .then((rows) => {
        setContacts(rows);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, []);

  useEffect(load, [load]);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    setSaving(true);
    try {
      const created = await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      setName('');
      setPhone('');
      setNotice(`${created.name} was added to your trusted contacts.`);
      load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onSendTest(c: Contact) {
    setTestingId(c.id);
    setTestResult(null);
    setTestError(null);
    try {
      const res = await api.sendTestAlert(c.id);
      setTestResult(`Test SMS sent to ${c.name} (${c.phone}): "${res.message_sent}"`);
    } catch (err) {
      setTestError(errorMessage(err));
    } finally {
      setTestingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const contact = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    setNotice(null);
    try {
      await api.deleteContact(contact.id);
      setContacts((prev) => prev?.filter((c) => c.id !== contact.id) ?? null);
      setConfirmOpen(false);
      setNotice(`${contact.name} was removed.`);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const selectedTier = CONTACT_TIERS.find((t) => t.value === role);

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Emergency Circle"
          title="Trusted Contacts Directory"
          description="When distress is detected, your circle receives a discreet automated SMS with your live coordinates. No communication is ever sent otherwise."
        />
        <div className="flex items-center gap-2">
          <Chip tone="neutral" icon={<Users className="size-3.5" />}>
            {contacts ? `${contacts.length} enrolled` : 'Loading…'}
          </Chip>
        </div>
      </div>

      {notice && <Notice tone="accent">{notice}</Notice>}
      {testResult && <Notice tone="accent">{testResult}</Notice>}
      {testError && <Notice tone="sand" title="Test SMS failed">{testError}</Notice>}

      {/* Two-Column Desktop Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left Column: Contacts Table (8 cols on xl) */}
        <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <Card as="section" aria-labelledby="contact-list-title">
            <CardHeader
              titleId="contact-list-title"
              eyebrow="Enrolled Circle"
              title="Active Contacts"
              actions={contacts ? <Chip tone="neutral" mono>{contacts.length}</Chip> : undefined}
            />
            <CardBody>
              {loadError && <Notice tone="sand" title="Couldn't load your contacts">{loadError}</Notice>}
              {!contacts && !loadError && <Loading label="Loading contacts" rows={3} />}
              {contacts && contacts.length === 0 && (
                <div className="flex flex-col items-center justify-center p-8 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface-muted text-ink-3">
                    <Users className="size-6" />
                  </span>
                  <p className="mt-3 text-medium font-medium text-ink">No contacts enrolled yet</p>
                  <p className="mt-1 text-small text-ink-2 max-w-sm">
                    Add at least one person you trust using the form on the right. They only receive messages when an emergency alert is dispatched.
                  </p>
                </div>
              )}
              {contacts && contacts.length > 0 && (
                <Table aria-label="Trusted contacts directory">
                  <TableHeader>
                    <TableColumn>Contact Name</TableColumn>
                    <TableColumn>Phone Number</TableColumn>
                    <TableColumn>Circle Tier</TableColumn>
                    <TableColumn align="end">Actions</TableColumn>
                  </TableHeader>
                  <TableBody items={contacts}>
                    {(c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-semibold text-ink">{c.name}</TableCell>
                        <TableCell>
                          <Mono className="text-small text-ink-2">{c.phone}</Mono>
                        </TableCell>
                        <TableCell>
                          <ContactTierBadge role={c.role} />
                        </TableCell>
                        <TableCell className="text-end">
                          <div className="flex items-center justify-end gap-2">
                            <Button
                              size="sm"
                              tone="ghost"
                              isLoading={testingId === c.id}
                              startContent={<Send className="size-3.5" />}
                              onPress={() => onSendTest(c)}
                            >
                              Test SMS
                            </Button>
                            <Button
                              size="sm"
                              tone="ghost"
                              aria-label={`Remove ${c.name}`}
                              startContent={<Trash2 aria-hidden="true" className="size-3.5" />}
                              onPress={() => {
                                setDeleteError(null);
                                setDeleteTarget(c);
                                setConfirmOpen(true);
                              }}
                            >
                              Remove
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              )}
            </CardBody>
          </Card>

          {/* Role-Tailored Dispatch Explanation */}
          <div className="rounded-large border border-hairline bg-surface p-6">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-accent">
                <Shield className="size-4" />
              </span>
              <span className="text-medium font-semibold text-ink">Role-Tailored Liaison Dispatch</span>
            </div>
            <p className="mt-2 text-small text-ink-2 leading-relaxed">
              When an alert is confirmed, the AI Liaison Agent generates tailored dispatches based on the contact&apos;s role. Primary contacts receive direct, urgent alerts with maps coordinates. Workplace contacts receive professional notices without personal distress panic. If the LLM is ever unavailable, a pre-compiled deterministic fallback template is sent immediately.
            </p>
          </div>
        </div>

        {/* Right Column: Sticky Add Contact Form (4 cols on xl) */}
        <div className="flex flex-col gap-6 lg:col-span-5 xl:col-span-4">
          <Card as="section" aria-labelledby="add-contact-title" className="sticky top-20">
            <CardHeader
              titleId="add-contact-title"
              eyebrow="Enrollment"
              title="Add a trusted contact"
              description="Enter contact details with international country code."
            />
            <CardBody>
              <form onSubmit={onAdd} className="flex flex-col gap-5">
                <Input
                  label="Full Name"
                  value={name}
                  onValueChange={setName}
                  placeholder="e.g. Priya Sharma"
                  autoComplete="off"
                  isRequired
                />
                <Input
                  label="Phone Number"
                  type="tel"
                  value={phone}
                  onValueChange={setPhone}
                  placeholder="+1 555 555 0100"
                  autoComplete="off"
                  description="Use E.164 format (+1..., +91...)."
                  classNames={{ input: 'font-mono' }}
                  isRequired
                />

                <RadioGroup
                  label="Circle Tier"
                  orientation="horizontal"
                  value={role}
                  onValueChange={(v) => setRole(v as ContactRole)}
                  description={selectedTier?.description}
                >
                  {CONTACT_TIERS.map((t) => (
                    <RadioPill key={t.value} value={t.value}>
                      {t.label}
                    </RadioPill>
                  ))}
                </RadioGroup>

                {formError && <Notice tone="sand" title="Enrollment notice">{formError}</Notice>}

                <Button
                  type="submit"
                  tone="primary"
                  size="lg"
                  isLoading={saving}
                  startContent={saving ? undefined : <UserPlus aria-hidden="true" className="size-4" />}
                >
                  {saving ? 'Enrolling contact…' : 'Enroll trusted contact'}
                </Button>
              </form>
            </CardBody>
          </Card>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmOpen}
        onOpenChange={(open) => {
          if (!deleting) setConfirmOpen(open);
        }}
        title={`Remove ${deleteTarget?.name ?? 'this contact'}?`}
        confirmLabel="Remove contact"
        cancelLabel="Keep contact"
        onConfirm={confirmDelete}
        isPending={deleting}
        error={deleteError ? <Notice tone="sand" title="Couldn't remove this contact">{deleteError}</Notice> : undefined}
      >
        <p>
          They will no longer receive a message if an alert is sent. This can&apos;t be undone; you can add them again later.
        </p>
      </ConfirmModal>
    </div>
  );
}
