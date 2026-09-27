'use client';

import { useEffect, useState } from 'react';
import NextLink from 'next/link';
import {
  ArrowRight,
  History,
  KeyRound,
  MapPin,
  Navigation,
  Send,
  Shield,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, errorMessage, type Alert, type Contact, type SafetyConfig } from '@/api';
import { useAuth } from '@/auth';
import AlertRow from '@/components/domain/AlertRow';
import ContactTierBadge from '@/components/domain/ContactTierBadge';
import DesktopSessionHub from '@/components/domain/DesktopSessionHub';
import { useProtectionStatus } from '@/components/domain/ProtectionStatus';
import { Button, LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { TextLink } from '@/components/ui/link';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { StatusDot } from '@/components/ui/status-dot';
import { Mono } from '@/components/ui/text';
import { humanize } from '@/format';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import { SafeHavenModule } from '@/plugins/safe_havens';

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const todayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export default function HomePage() {
  const { session } = useAuth();
  const { status } = useProtectionStatus();
  const currentLocation = useCurrentLocation();

  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [config, setConfig] = useState<SafetyConfig | null>(null);
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  const [testingContactId, setTestingContactId] = useState<string | null>(null);
  const [testSuccess, setTestSuccess] = useState<string | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listContacts()
      .then((rows) => {
        if (!cancelled) setContacts(rows);
      })
      .catch((err) => {
        if (!cancelled) setContactsError(errorMessage(err));
      });
    api
      .getConfig()
      .then((c) => {
        if (!cancelled) setConfig(c);
      })
      .catch(() => undefined);
    api
      .listAlerts({ limit: 4 })
      .then((page) => {
        if (!cancelled) setAlerts(page.items);
      })
      .catch((err) => {
        if (!cancelled) setAlertsError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSendTest(contact: Contact) {
    setTestingContactId(contact.id);
    setTestSuccess(null);
    setTestError(null);
    try {
      await api.sendTestAlert(contact.id);
      setTestSuccess(`Test alert sent to ${contact.name} (${contact.phone})`);
    } catch (err: unknown) {
      setTestError(err instanceof Error ? err.message : 'Failed to send test alert.');
    } finally {
      setTestingContactId(null);
    }
  }

  const firstName = session?.user.name.split(' ')[0] || 'there';
  const phrasesSet = config ? Number(config.codeword_set) + Number(config.cancelword_set) : null;
  const isProtected = !!status?.protection_active;

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {/* Desktop Dashboard Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-6 lg:flex-row lg:items-end">
        <PageHeader
          eyebrow={todayFormat.format(new Date())}
          title={`Welcome back, ${firstName}`}
          description="SilentSignal Non-Verbal Distress Console · Continuous ambient safety & discreet circles."
        />
        <div className="flex items-center gap-3">
          <LinkButton tone="secondary" href="/settings" startContent={<KeyRound className="size-4" />}>
            Configure Phrases
          </LinkButton>
          <LinkButton tone="primary" href="/contacts" startContent={<UserPlus className="size-4" />}>
            Add Contact
          </LinkButton>
        </div>
      </div>

      {/* Desktop 4-Metric Command Row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Protection Status */}
        <div className="flex flex-col justify-between rounded-large border border-hairline bg-surface p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-small font-medium text-ink-2">Protection Engine</span>
            <StatusDot tone={isProtected ? 'live' : 'off'} pulse={isProtected} />
          </div>
          <div className="my-2 flex items-baseline gap-2">
            <span className="text-h2 font-semibold text-ink sm:text-h1">
              {isProtected ? 'Active' : 'Standby'}
            </span>
            <Chip tone={isProtected ? 'accent' : 'neutral'}>
              {humanize(status?.sensitivity_level ?? 'medium')}
            </Chip>
          </div>
          <div className="flex items-center justify-between text-2xs text-ink-3">
            <span>{isProtected ? 'Continuous audio eval' : 'Ready to start'}</span>
            <NextLink href="/settings" className="font-medium text-route hover:underline">
              Adjust sensitivity
            </NextLink>
          </div>
        </div>

        {/* KPI 2: Trusted Circle */}
        <div className="flex flex-col justify-between rounded-large border border-hairline bg-surface p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-small font-medium text-ink-2">Trusted Circle</span>
            <Users className="size-4 text-route" aria-hidden="true" />
          </div>
          <div className="my-2 flex items-baseline gap-2">
            <span className="text-h2 font-semibold text-ink sm:text-h1">
              {contacts ? contacts.length : '—'}
            </span>
            <span className="text-small text-ink-2">contacts enrolled</span>
          </div>
          <div className="flex items-center justify-between text-2xs text-ink-3">
            <span>Primary SMS dispatch ready</span>
            <NextLink href="/contacts" className="font-medium text-route hover:underline">
              Manage circle
            </NextLink>
          </div>
        </div>

        {/* KPI 3: Secret Phrases */}
        <div className="flex flex-col justify-between rounded-large border border-hairline bg-surface p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-small font-medium text-ink-2">Discreet Words</span>
            <Shield className="size-4 text-accent" aria-hidden="true" />
          </div>
          <div className="my-2 flex items-baseline gap-2">
            <span className="text-h2 font-semibold text-ink sm:text-h1">
              {phrasesSet !== null ? `${phrasesSet}/2` : '—'}
            </span>
            <span className="text-small text-ink-2">passphrases set</span>
          </div>
          <div className="flex items-center justify-between text-2xs text-ink-3">
            <span>{config?.codeword_set ? 'Trigger word armed' : 'Not configured'}</span>
            <NextLink href="/settings" className="font-medium text-route hover:underline">
              View phrases
            </NextLink>
          </div>
        </div>

        {/* KPI 4: Safe Havens */}
        <div className="flex flex-col justify-between rounded-large border border-hairline bg-surface p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-small font-medium text-ink-2">Safe Places</span>
            <MapPin className="size-4 text-route" aria-hidden="true" />
          </div>
          <div className="my-2 flex items-baseline gap-2">
            <span className="text-h2 font-semibold text-ink sm:text-h1">4</span>
            <span className="text-small text-ink-2">locations nearby</span>
          </div>
          <div className="flex items-center justify-between text-2xs text-ink-3">
            <span>Avg ~8 min walking ETA</span>
            <NextLink href="/safe-places" className="font-medium text-route hover:underline">
              Open map
            </NextLink>
          </div>
        </div>
      </div>

      {/* Main Multi-Column Desktop Grid */}
      <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left / Center 8 Columns: Desktop Session Hub & Recent History */}
        <div className="flex flex-col gap-6 lg:col-span-8 lg:gap-8">
          <DesktopSessionHub
            codewordMasked={config?.codeword_masked}
            cancelwordMasked={config?.cancelword_masked}
          />

          <Card as="section" aria-labelledby="recent-alerts-title">
            <CardHeader
              titleId="recent-alerts-title"
              eyebrow="Audit Trail"
              title="Recent Alert Incidents"
              actions={
                <TextLink href="/alerts" className="flex items-center gap-1 font-medium">
                  View full history
                  <ArrowRight className="size-3.5" />
                </TextLink>
              }
            />
            <div className="pt-2 pb-2">
              {alertsError && (
                <div className="px-4 pb-4 sm:px-6">
                  <Notice tone="sand" title="Couldn't load alerts">
                    {alertsError}
                  </Notice>
                </div>
              )}
              {!alerts && !alertsError && (
                <Loading label="Loading recent alerts" className="px-4 pb-4 sm:px-6" />
              )}
              {alerts && alerts.length === 0 && (
                <div className="flex flex-col items-center justify-center p-8 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-surface-muted text-ink-3">
                    <ShieldCheck className="size-6" />
                  </span>
                  <p className="mt-3 text-medium font-medium text-ink">All Clear · No Incidents Logged</p>
                  <p className="mt-1 text-small text-ink-2 max-w-sm">
                    If distress or your secret phrase is detected during a session, full incident telemetry will be recorded here.
                  </p>
                </div>
              )}
              {alerts && alerts.length > 0 && (
                <ul className="divide-y divide-hairline">
                  {alerts.map((a) => (
                    <AlertRow key={a.id} alert={a} summaryLength={120} />
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        {/* Right 4 Columns: Safe Havens Navigator & Trusted Circle Directory */}
        <div className="flex flex-col gap-6 lg:col-span-4 lg:gap-8">
          {/* Safe Havens Interactive Widget */}
          <div className="flex flex-col gap-3">
            <SafeHavenModule userLocation={currentLocation} variant="compact" />
            <LinkButton
              tone="anchor"
              size="lg"
              fullWidth
              href="/safe-places"
              startContent={<Navigation aria-hidden="true" className="size-4" />}
            >
              Interactive Route Navigator
            </LinkButton>
          </div>

          {/* Trusted Contacts Quick Directory with Test Dispatch */}
          <Card as="section" aria-labelledby="contacts-summary-title">
            <CardHeader
              titleId="contacts-summary-title"
              eyebrow="Emergency Circle"
              title="Trusted Contacts"
              actions={
                contacts && contacts.length > 0 ? (
                  <TextLink href="/contacts">Manage</TextLink>
                ) : undefined
              }
            />
            <CardBody className="flex flex-col gap-4">
              {testSuccess && <Notice tone="accent">{testSuccess}</Notice>}
              {testError && <Notice tone="sand" title="SMS notice">{testError}</Notice>}
              {contactsError && (
                <Notice tone="sand" title="Couldn't load contacts">
                  {contactsError}
                </Notice>
              )}
              {!contacts && !contactsError && <Loading label="Loading contacts" rows={2} />}
              {contacts && contacts.length === 0 && (
                <div className="flex flex-col items-start gap-4">
                  <p className="text-medium text-ink-2">
                    Add at least one person you trust. They receive an automated discreet text with your location only when an alert fires.
                  </p>
                  <LinkButton
                    tone="primary"
                    href="/contacts"
                    startContent={<UserPlus aria-hidden="true" className="size-4" />}
                  >
                    Add a trusted contact
                  </LinkButton>
                </div>
              )}
              {contacts && contacts.length > 0 && (
                <ul className="flex flex-col divide-y divide-hairline">
                  {contacts.map((c) => (
                    <li
                      key={c.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-col">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-medium font-medium text-ink">{c.name}</span>
                          <ContactTierBadge role={c.role} />
                        </div>
                        <Mono className="text-small text-ink-2">{c.phone}</Mono>
                      </div>

                      <Button
                        size="sm"
                        tone="ghost"
                        title={`Send test SMS to ${c.name}`}
                        isLoading={testingContactId === c.id}
                        startContent={<Send className="size-3.5" />}
                        onPress={() => handleSendTest(c)}
                      >
                        Test SMS
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* Attacker-Safe & Discreet Reassurance */}
          <div className="flex flex-col gap-2 rounded-large border border-hairline bg-surface-muted/50 p-4 text-small">
            <div className="flex items-center gap-2 font-medium text-ink">
              <ShieldCheck className="size-4 text-accent" />
              <span>Attacker-Safe Design</span>
            </div>
            <p className="text-ink-2">
              SilentSignal never emits rings, alarms, or visual panic banners. If an emergency occurs, your contacts are quietly notified behind the scenes.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
