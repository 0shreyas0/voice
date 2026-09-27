'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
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

  // The target outlives `confirmOpen` so the modal keeps its text during the closing animation.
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
      <PageHeader
        eyebrow="People"
        title="Trusted contacts"
        description="When an alert is sent, these people receive a discreet message with the time and your location. Nothing is sent to them otherwise."
      />

      {notice && <Notice tone="accent">{notice}</Notice>}

      <Card as="section" aria-labelledby="contact-list-title">
        <CardHeader
          titleId="contact-list-title"
          title="Your contacts"
          actions={contacts ? <Chip tone="neutral" mono>{contacts.length}</Chip> : undefined}
        />
        <CardBody>
          {loadError && <Notice tone="sand" title="Couldn't load your contacts">{loadError}</Notice>}
          {!contacts && !loadError && <Loading label="Loading contacts" rows={3} />}
          {contacts && contacts.length === 0 && (
            <p className="text-medium text-ink-2">
              No contacts yet. Add at least one person you trust below. They&apos;ll only be contacted if an alert is
              triggered.
            </p>
          )}
          {contacts && contacts.length > 0 && (
            <Table aria-label="Trusted contacts">
              <TableHeader>
                <TableColumn>Name</TableColumn>
                <TableColumn>Phone</TableColumn>
                <TableColumn>Tier</TableColumn>
                <TableColumn align="end">
                  <span className="sr-only">Actions</span>
                </TableColumn>
              </TableHeader>
              <TableBody items={contacts}>
                {(c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>
                      <Mono className="text-ink-2">{c.phone}</Mono>
                    </TableCell>
                    <TableCell>
                      <ContactTierBadge role={c.role} />
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        tone="ghost"
                        aria-label={`Remove ${c.name}`}
                        startContent={<Trash2 aria-hidden="true" className="size-4" />}
                        onPress={() => {
                          setDeleteError(null);
                          setDeleteTarget(c);
                          setConfirmOpen(true);
                        }}
                      >
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card as="section" aria-labelledby="add-contact-title">
        <CardHeader titleId="add-contact-title" title="Add a contact" />
        <CardBody>
          <form onSubmit={onAdd} className="flex flex-col gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Full name" value={name} onValueChange={setName} placeholder="Alex Johnson" autoComplete="off" isRequired />
              <Input
                label="Phone number"
                type="tel"
                value={phone}
                onValueChange={setPhone}
                placeholder="+1 555 555 0100"
                autoComplete="off"
                description="Include the country code, e.g. +1 555 555 0100 or +91 98765 43210."
                classNames={{ input: 'font-mono' }}
                isRequired
              />
            </div>

            <RadioGroup
              label="Tier"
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

            {formError && <Notice tone="sand" title="Couldn't add this contact">{formError}</Notice>}

            <div>
              <Button type="submit" tone="primary" isLoading={saving} startContent={saving ? undefined : <UserPlus aria-hidden="true" className="size-4" />}>
                {saving ? 'Adding…' : 'Add contact'}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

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
          They will no longer receive a message if an alert is sent. This can&apos;t be undone; you can add them again
          later.
        </p>
      </ConfirmModal>
    </div>
  );
}
