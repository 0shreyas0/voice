'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BadgeCheck, KeyRound, Pencil, RefreshCw, Send, Shield, ShieldCheck, ShieldOff, Trash2, UserPlus, Users } from 'lucide-react';
import { api, errorMessage, type Contact, type ContactRole } from '@/api';
import ContactTierBadge, { CONTACT_TIERS } from '@/components/domain/ContactTierBadge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Loading } from '@/components/ui/loading';
import { ConfirmModal, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/modal';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { RadioGroup, RadioPill } from '@/components/ui/radio';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/table';
import { Heading, Mono } from '@/components/ui/text';
import { formatPhone } from '@/format';

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // ── Add form ──────────────────────────────────────────────────
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ContactRole>('primary');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // ── OTP Verification Modal ────────────────────────────────────
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otpTarget, setOtpTarget] = useState<Contact | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [debugOtp, setDebugOtp] = useState<string | null>(null);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpResending, setOtpResending] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccess, setOtpSuccess] = useState(false);

  // ── Edit modal ────────────────────────────────────────────────
  const [editTarget, setEditTarget] = useState<Contact | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<ContactRole>('primary');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // ── Test SMS ──────────────────────────────────────────────────
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // ── Delete modal ──────────────────────────────────────────────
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

  // ── Handlers ──────────────────────────────────────────────────

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    setSaving(true);
    try {
      const created = await api.addContact({ name: name.trim(), phone: phone.trim(), role });
      setName('');
      setPhone('');
      load();

      // Immediately open OTP Verification Modal
      setOtpTarget(created);
      setDebugOtp(created.debug_otp ?? null);
      setOtpCode(created.debug_otp ?? '');
      setOtpError(null);
      setOtpSuccess(false);
      setOtpModalOpen(true);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function openVerifyModal(c: Contact) {
    setOtpTarget(c);
    setOtpCode(c.debug_otp ?? '');
    setDebugOtp(c.debug_otp ?? null);
    setOtpError(null);
    setOtpSuccess(false);
    setOtpModalOpen(true);
    try {
      const res = await api.sendContactOtp(c.id);
      if (res.debug_otp) {
        setDebugOtp(res.debug_otp);
        setOtpCode(res.debug_otp);
      }
    } catch {
      // ignore
    }
  }

  async function onVerifyOtp() {
    if (!otpTarget || !otpCode.trim()) return;
    setOtpVerifying(true);
    setOtpError(null);
    try {
      await api.verifyContactOtp(otpTarget.id, otpCode.trim());
      setOtpSuccess(true);
      setNotice(`✓ ${otpTarget.name} (${formatPhone(otpTarget.phone)}) has been verified.`);
      load();
      setTimeout(() => {
        setOtpModalOpen(false);
      }, 1000);
    } catch (err) {
      setOtpError(errorMessage(err));
    } finally {
      setOtpVerifying(false);
    }
  }

  async function onResendOtp() {
    if (!otpTarget) return;
    setOtpResending(true);
    setOtpError(null);
    try {
      const res = await api.sendContactOtp(otpTarget.id);
      if (res.debug_otp) {
        setDebugOtp(res.debug_otp);
        setOtpCode(res.debug_otp);
      }
      setNotice(`New verification code sent to ${formatPhone(otpTarget.phone)}.`);
    } catch (err) {
      setOtpError(errorMessage(err));
    } finally {
      setOtpResending(false);
    }
  }

  function openEdit(c: Contact) {
    setEditTarget(c);
    setEditName(c.name);
    setEditRole((c.role as ContactRole) ?? 'primary');
    setEditError(null);
    setEditOpen(true);
  }

  async function onSaveEdit() {
    if (!editTarget) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const updated = await api.updateContact(editTarget.id, {
        name: editName.trim() || undefined,
        role: editRole,
      });
      setContacts((prev) => prev?.map((c) => (c.id === updated.id ? updated : c)) ?? null);
      setEditOpen(false);
      setNotice(`${updated.name} was updated.`);
    } catch (err) {
      setEditError(errorMessage(err));
    } finally {
      setEditSaving(false);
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
      setNotice(`${contact.name} was removed from your emergency circle.`);
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  const selectedTier = CONTACT_TIERS.find((t) => t.value === role);
  const editSelectedTier = CONTACT_TIERS.find((t) => t.value === editRole);

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {/* Page header */}
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow="Emergency Circle"
          title="Trusted Contacts"
          description="When distress is detected, your circle receives a discreet SMS with your live location. No messages are ever sent otherwise."
        />
        <div className="flex items-center gap-2">
          <Chip tone="neutral" icon={<Users className="size-3.5" />}>
            {contacts ? `${contacts.length} enrolled` : 'Loading…'}
          </Chip>
        </div>
      </div>

      {/* Feedback notices */}
      {notice && <Notice tone="accent">{notice}</Notice>}
      {testResult && <Notice tone="accent">{testResult}</Notice>}
      {testError && <Notice tone="sand" title="Test SMS failed">{testError}</Notice>}

      {/* Two-column layout */}
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">

        {/* Left: Contacts table */}
        <div className="flex flex-col gap-6 lg:col-span-7 xl:col-span-8">
          <Card as="section" aria-labelledby="contact-list-title">
            <CardHeader
              titleId="contact-list-title"
              eyebrow="Enrolled Circle"
              title="Active Contacts"
              actions={contacts ? <Chip tone="neutral" mono>{contacts.length}</Chip> : undefined}
            />
            <CardBody>
              {loadError && <Notice tone="sand" title="Couldn't load contacts">{loadError}</Notice>}
              {!contacts && !loadError && <Loading label="Loading contacts" rows={3} />}

              {contacts && contacts.length === 0 && (
                <div className="flex flex-col items-center justify-center p-8 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface-muted text-ink-3">
                    <Users className="size-6" />
                  </span>
                  <p className="mt-3 text-medium font-medium text-ink">No contacts enrolled yet</p>
                  <p className="mt-1 text-small text-ink-2 max-w-sm">
                    Add at least one person you trust using the form on the right. They only hear from SilentSignal when an alert fires.
                  </p>
                </div>
              )}

              {contacts && contacts.length > 0 && (
                <Table aria-label="Trusted contacts directory">
                  <TableHeader>
                    <TableColumn>Name</TableColumn>
                    <TableColumn>Phone</TableColumn>
                    <TableColumn>Tier</TableColumn>
                    <TableColumn>Status</TableColumn>
                    <TableColumn align="end">Actions</TableColumn>
                  </TableHeader>
                  <TableBody items={contacts}>
                    {(c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-semibold text-ink">{c.name}</TableCell>
                        <TableCell>
                          <Mono className="text-small text-ink-2">{formatPhone(c.phone)}</Mono>
                        </TableCell>
                        <TableCell>
                          <ContactTierBadge role={c.role} />
                        </TableCell>
                        <TableCell>
                          {c.is_verified ? (
                            <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-accent">
                              <BadgeCheck className="size-3.5" aria-hidden="true" />
                              Verified
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-ink-3">
                                <ShieldOff className="size-3.5" aria-hidden="true" />
                                Unverified
                              </span>
                              <Button
                                size="sm"
                                tone="secondary"
                                className="h-6 px-2 text-3xs font-medium"
                                onPress={() => openVerifyModal(c)}
                              >
                                Verify OTP
                              </Button>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-end">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              tone="ghost"
                              aria-label={`Edit ${c.name}`}
                              startContent={<Pencil aria-hidden="true" className="size-3.5" />}
                              onPress={() => openEdit(c)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              tone="ghost"
                              isLoading={testingId === c.id}
                              startContent={<Send className="size-3.5" />}
                              onPress={() => onSendTest(c)}
                            >
                              Test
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

          {/* Dispatch explainer */}
          <div className="rounded-large border border-hairline bg-surface p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-accent">
                <Shield className="size-4" />
              </span>
              <span className="text-medium font-semibold text-ink">Role-Tailored Dispatch & Consent Pipeline</span>
            </div>
            <p className="mt-2 text-small text-ink-2 leading-relaxed">
              Enrolled contacts receive a one-time SMS verification code before they can receive emergency location dispatches. Primary contacts receive urgent live location pins; workplace contacts receive formal notices.
            </p>
          </div>
        </div>

        {/* Right: Add form */}
        <div className="flex flex-col gap-6 lg:col-span-5 xl:col-span-4">
          <Card as="section" aria-labelledby="add-contact-title" className="sticky top-20">
            <CardHeader
              titleId="add-contact-title"
              eyebrow="Enrollment"
              title="Add a trusted contact"
              description="A 6-digit verification code will be sent to the contact's phone."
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
                  label="Mobile Number"
                  type="tel"
                  value={phone}
                  onValueChange={setPhone}
                  placeholder="e.g. 98765 43210"
                  autoComplete="off"
                  description="Enter 10-digit mobile number. All Indian numbers are automatically formatted."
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
                  {saving ? 'Enrolling & Sending OTP…' : 'Enroll trusted contact'}
                </Button>
              </form>
            </CardBody>
          </Card>
        </div>
      </div>

      {/* ── OTP Verification Modal ─────────────────────────────── */}
      <Modal
        isOpen={otpModalOpen}
        onOpenChange={(open) => {
          if (!otpVerifying) setOtpModalOpen(open);
        }}
      >
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>
                <div className="flex items-center gap-2">
                  <span className="grid size-8 place-items-center rounded-full bg-accent-soft text-accent">
                    <KeyRound className="size-4" />
                  </span>
                  <Heading level="h2">Verify Contact Number</Heading>
                </div>
                <p className="text-small text-ink-2">
                  We sent a 6-digit security verification code to <span className="font-semibold text-ink">{otpTarget?.name}</span> at <Mono className="font-semibold text-ink">{formatPhone(otpTarget?.phone)}</Mono>.
                </p>
              </ModalHeader>
              <ModalBody className="flex flex-col gap-4">
                {debugOtp && (
                  <div className="flex items-center justify-between rounded-medium border border-hairline bg-surface-muted p-3">
                    <div className="flex flex-col">
                      <span className="text-3xs font-semibold uppercase tracking-wider text-ink-3">Local Dev Code</span>
                      <Mono className="text-small font-bold text-ink">{debugOtp}</Mono>
                    </div>
                    <Button
                      size="sm"
                      tone="secondary"
                      onPress={() => setOtpCode(debugOtp)}
                    >
                      Use Code
                    </Button>
                  </div>
                )}

                <Input
                  label="6-Digit Verification Code"
                  value={otpCode}
                  onValueChange={(v) => {
                    setOtpCode(v.trim());
                    setOtpError(null);
                  }}
                  placeholder="e.g. 123456"
                  maxLength={6}
                  autoFocus
                  classNames={{ input: 'font-mono text-center tracking-widest text-lg' }}
                  isRequired
                />

                {otpError && <Notice tone="sand" title="Verification failed">{otpError}</Notice>}
                {otpSuccess && (
                  <Notice tone="accent" title="Verified successfully">
                    This contact is now authorized and armed to receive emergency alerts.
                  </Notice>
                )}

                <div className="flex items-center justify-between text-2xs text-ink-3">
                  <span>Didn't receive code?</span>
                  <Button
                    size="sm"
                    tone="ghost"
                    isLoading={otpResending}
                    startContent={<RefreshCw className="size-3" />}
                    onPress={onResendOtp}
                  >
                    Resend Code
                  </Button>
                </div>
              </ModalBody>
              <ModalFooter>
                <Button tone="ghost" onPress={onClose} isDisabled={otpVerifying}>
                  Cancel
                </Button>
                <Button
                  tone="primary"
                  isLoading={otpVerifying}
                  isDisabled={!otpCode.trim() || otpSuccess}
                  onPress={onVerifyOtp}
                >
                  Verify & Arm Contact
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* ── Edit modal ─────────────────────────────────────────── */}
      <Modal isOpen={editOpen} onOpenChange={(open) => { if (!editSaving) setEditOpen(open); }}>
        <ModalContent>
          {(onClose) => (
            <>
              <ModalHeader>
                <Heading level="h2">Edit contact</Heading>
                <p className="text-small text-ink-2">
                  Phone number cannot be changed after enrollment. To change it, remove and re-add the contact.
                </p>
              </ModalHeader>
              <ModalBody>
                <Input
                  label="Full Name"
                  value={editName}
                  onValueChange={setEditName}
                  placeholder="Full name"
                  autoComplete="off"
                  isRequired
                />

                <RadioGroup
                  label="Circle Tier"
                  orientation="horizontal"
                  value={editRole}
                  onValueChange={(v) => setEditRole(v as ContactRole)}
                  description={editSelectedTier?.description}
                >
                  {CONTACT_TIERS.map((t) => (
                    <RadioPill key={t.value} value={t.value}>
                      {t.label}
                    </RadioPill>
                  ))}
                </RadioGroup>

                {editTarget && (
                  <div className="rounded-medium bg-surface-muted px-3 py-2 text-small text-ink-2">
                    <span className="font-medium text-ink-3">Phone: </span>
                    <Mono>{formatPhone(editTarget.phone)}</Mono>
                    <span className="ml-3 text-ink-3">(locked)</span>
                  </div>
                )}

                {editError && <Notice tone="sand" title="Couldn't save changes">{editError}</Notice>}
              </ModalBody>
              <ModalFooter>
                <Button tone="ghost" onPress={onClose} isDisabled={editSaving}>
                  Cancel
                </Button>
                <Button
                  tone="primary"
                  isLoading={editSaving}
                  isDisabled={!editName.trim()}
                  onPress={onSaveEdit}
                >
                  Save changes
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>

      {/* ── Delete confirmation ───────────────────────────────── */}
      <ConfirmModal
        isOpen={confirmOpen}
        onOpenChange={(open) => { if (!deleting) setConfirmOpen(open); }}
        title={`Remove ${deleteTarget?.name ?? 'this contact'}?`}
        confirmLabel="Remove contact"
        cancelLabel="Keep contact"
        onConfirm={confirmDelete}
        isPending={deleting}
        error={deleteError ? <Notice tone="sand" title="Couldn't remove this contact">{deleteError}</Notice> : undefined}
      >
        <p>
          They will no longer receive a message if an alert is sent. You can add them again at any time.
        </p>
      </ConfirmModal>
    </div>
  );
}
