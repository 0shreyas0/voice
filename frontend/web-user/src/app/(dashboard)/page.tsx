'use client';

import { useEffect, useState } from 'react';
import { Navigation, UserPlus } from 'lucide-react';
import { api, errorMessage, type Alert, type Contact, type SafetyConfig } from '@/api';
import { useAuth } from '@/auth';
import AlertRow from '@/components/domain/AlertRow';
import ContactTierBadge from '@/components/domain/ContactTierBadge';
import ProtectionSummary from '@/components/domain/ProtectionSummary';
import { LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { TextLink } from '@/components/ui/link';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { Mono } from '@/components/ui/text';
import { useCurrentLocation } from '@/hooks/useCurrentLocation';
import { SafeHavenModule } from '@/plugins/safe_havens';

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const todayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export default function HomePage() {
  const { session } = useAuth();
  const currentLocation = useCurrentLocation();

  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [contactsError, setContactsError] = useState<string | null>(null);
  const [config, setConfig] = useState<SafetyConfig | null>(null);
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listContacts()
      .then((rows) => { if (!cancelled) setContacts(rows); })
      .catch((err) => { if (!cancelled) setContactsError(errorMessage(err)); });
    api
      .getConfig()
      .then((c) => { if (!cancelled) setConfig(c); })
      .catch(() => undefined);
    api
      .listAlerts({ limit: 3 })
      .then((page) => { if (!cancelled) setAlerts(page.items); })
      .catch((err) => { if (!cancelled) setAlertsError(errorMessage(err)); });
    return () => { cancelled = true; };
  }, []);

  const firstName = session?.user.name.split(' ')[0] || 'there';
  const phrasesSet = config ? Number(config.codeword_set) + Number(config.cancelword_set) : null;
  const lastAlert = alerts ? (alerts[0] ? shortDate.format(new Date(alerts[0].triggered_at)) : 'None') : null;

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader eyebrow={todayFormat.format(new Date())} title={`Hi, ${firstName}`} description="Here is where things stand." />

      <div className="grid gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex flex-col gap-6 lg:col-span-7 lg:gap-8">
          <ProtectionSummary contactsCount={contacts?.length ?? null} phrasesSet={phrasesSet} lastAlert={lastAlert} />

          <Card as="section" aria-labelledby="recent-alerts-title">
            <CardHeader titleId="recent-alerts-title" eyebrow="History" title="Recent alerts" actions={<TextLink href="/alerts">View all</TextLink>} />
            <div className="pt-2 pb-2">
              {alertsError && (
                <div className="px-4 pb-4 sm:px-6">
                  <Notice tone="sand" title="Couldn't load alerts">{alertsError}</Notice>
                </div>
              )}
              {!alerts && !alertsError && <Loading label="Loading recent alerts" className="px-4 pb-4 sm:px-6" />}
              {alerts && alerts.length === 0 && (
                <p className="px-4 pb-4 text-medium text-ink-2 sm:px-6">No alerts yet. If one is ever triggered, it appears here.</p>
              )}
              {alerts && alerts.length > 0 && (
                <ul className="divide-y divide-hairline">
                  {alerts.map((a) => (
                    <AlertRow key={a.id} alert={a} summaryLength={110} />
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-5 lg:gap-8">
          {/* Safe Havens plugin widget */}
          <div className="flex flex-col gap-3">
            <SafeHavenModule userLocation={currentLocation} variant="compact" />
            <LinkButton tone="anchor" size="lg" fullWidth href="/safe-places" startContent={<Navigation aria-hidden="true" className="size-4" />}>
              Plan a safe walk
            </LinkButton>
          </div>
          {/* End Safe Havens plugin widget */}

          <Card as="section" aria-labelledby="contacts-summary-title">
            <CardHeader
              titleId="contacts-summary-title"
              eyebrow="People"
              title="Trusted contacts"
              actions={contacts && contacts.length > 0 ? <TextLink href="/contacts">Manage</TextLink> : undefined}
            />
            <CardBody>
              {contactsError && <Notice tone="sand" title="Couldn't load contacts">{contactsError}</Notice>}
              {!contacts && !contactsError && <Loading label="Loading contacts" rows={2} />}
              {contacts && contacts.length === 0 && (
                <div className="flex flex-col items-start gap-4">
                  <p className="text-medium text-ink-2">
                    Add at least one person you trust. They only hear from SilentSignal if an alert is triggered.
                  </p>
                  <LinkButton tone="primary" href="/contacts" startContent={<UserPlus aria-hidden="true" className="size-4" />}>
                    Add a trusted contact
                  </LinkButton>
                </div>
              )}
              {contacts && contacts.length > 0 && (
                <ul className="flex flex-col divide-y divide-hairline">
                  {contacts.slice(0, 4).map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-medium font-medium text-ink">{c.name}</span>
                        <Mono className="text-small text-ink-2">{c.phone}</Mono>
                      </div>
                      <ContactTierBadge role={c.role} />
                    </li>
                  ))}
                </ul>
              )}
              {contacts && contacts.length > 4 && (
                <p className="pt-3 text-small text-ink-2">
                  and <Mono>{contacts.length - 4}</Mono> more
                </p>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
