'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage, type Alert } from '@/api';
import AlertRow from '@/components/domain/AlertRow';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loading } from '@/components/ui/loading';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';
import { Heading, Mono } from '@/components/ui/text';

const PAGE_SIZE = 10;

export default function AlertsPage() {
  const [items, setItems] = useState<Alert[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.listAlerts({ limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.next_before);
      })
      .catch((err) => { if (!cancelled) setError(errorMessage(err)); });
    return () => { cancelled = true; };
  }, []);

  async function loadOlder() {
    if (!cursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.listAlerts({ limit: PAGE_SIZE, before: cursor });
      setItems((prev) => {
        const seen = new Set((prev ?? []).map((a) => a.id));
        return [...(prev ?? []), ...page.items.filter((a) => !seen.has(a.id))];
      });
      setCursor(page.next_before);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <PageHeader
        eyebrow="History"
        title="Alert history"
        description="Every alert, newest first. Each entry includes a brief summary of what was detected."
      />

      {error && <Notice tone="sand" title="Couldn't load alerts">{error}</Notice>}
      {!items && !error && <Loading label="Loading alerts" rows={4} />}

      {items && items.length === 0 && (
        <Card>
          <div className="flex flex-col gap-2 p-6">
            <Heading level="h2">No alerts yet</Heading>
            <p className="text-medium text-ink-2">
              If an alert is ever triggered, it will appear here with a summary of what was detected.
            </p>
          </div>
        </Card>
      )}

      {items && items.length > 0 && (
        <>
          <Card as="section" aria-label="Alerts">
            <ul className="divide-y divide-hairline">
              {items.map((a) => (
                <AlertRow key={a.id} alert={a} />
              ))}
            </ul>
          </Card>
          <div className="flex items-center justify-center">
            {cursor ? (
              <Button tone="secondary" onPress={loadOlder} isLoading={loadingMore}>
                {loadingMore ? 'Loading…' : 'Load older alerts'}
              </Button>
            ) : (
              <p className="text-small text-ink-2">
                All <Mono>{items.length}</Mono> alerts shown.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
