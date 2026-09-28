// History tab — alert history list for mobile.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { ApiError, type Alert, type ApiClient } from '../api/client';
import { Button, Card, CardSection, Chip, Hairline, Note, Screen, Text } from '../components/ui';
import { ChevronRight, Clock } from '../components/ui/icons';
import { useTokens } from '../components/ui/tokens';

const msg = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e));

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function resolutionLabel(a: Alert): string {
  if (a.resolution === 'cancelled') return 'Cancelled';
  if (a.resolution === 'confirmed') return 'Confirmed';
  if (a.resolution === 'contact_acknowledged') return 'Acknowledged';
  if (a.resolution === 'timed_out') return 'Timed out';
  if (a.queue_published_at) return 'Dispatched';
  return 'Active';
}

function triggerLabel(a: Alert): string {
  if (!a.confidence_breakdown) return a.is_test ? 'Test' : '—';
  const b = a.confidence_breakdown;
  if (b.manual_trigger) return 'Manual SOS';
  if (b.codeword_used) return 'Code word';
  if (Array.isArray(b.indicators) && b.indicators.length > 0) return (b.indicators as string[]).join(', ');
  return 'Auto-detection';
}

function AlertRow({ alert, onPress }: { alert: Alert; onPress: () => void }) {
  const tokens = useTokens();
  const label = resolutionLabel(alert);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center gap-3 py-3 active:bg-surface-muted"
    >
      <View className="flex-1 gap-1">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text variant="small" className="text-ink-3 font-mono">
            {shortDate(alert.triggered_at)}
          </Text>
          {alert.is_test && (
            <Chip label="Test" tone="neutral" />
          )}
        </View>
        <Text variant="body" className="font-medium">{triggerLabel(alert)}</Text>
        <Text variant="small" className="text-ink-2">{label}</Text>
      </View>
      <ChevronRight size={16} color={tokens['ink-3']} />
    </Pressable>
  );
}

import { ConfidenceBreakdownCard } from '../components/domain';

function AlertDetail({ alert, onBack }: { alert: Alert; onBack: () => void }) {
  const b = alert.confidence_breakdown;

  return (
    <Screen>
      <Button variant="link" title="← Back to history" onPress={onBack} />

      <View className="gap-1">
        <Text variant="h1">{triggerLabel(alert)}</Text>
        <Text variant="small" className="text-ink-3 font-mono">{shortDate(alert.triggered_at)}</Text>
      </View>

      <Card>
        <CardSection className="gap-3">
          <View className="flex-row justify-between">
            <Text variant="label">Resolution</Text>
            <Text variant="body">{resolutionLabel(alert)}</Text>
          </View>
          <Hairline />
          <View className="flex-row justify-between">
            <Text variant="label">Test alert</Text>
            <Text variant="body">{alert.is_test ? 'Yes' : 'No'}</Text>
          </View>
          {alert.location_lat != null && (
            <>
              <Hairline />
              <View className="flex-row justify-between">
                <Text variant="label">Location</Text>
                <Text variant="small" className="font-mono text-ink-2">
                  {(alert.location_lat as number).toFixed(5)}, {(alert.location_lng as number).toFixed(5)}
                </Text>
              </View>
            </>
          )}
        </CardSection>
      </Card>

      {/* Visual Confidence Breakdown Graph */}
      {b && (
        <ConfidenceBreakdownCard
          breakdown={b as any}
          title="Distress Acoustic Evidence"
        />
      )}

      {alert.summary_text && (
        <Card>
          <CardSection>
            <Text variant="label">AI Incident Summary</Text>
            <Text variant="body" className="text-ink-2 leading-relaxed mt-1">{alert.summary_text}</Text>
          </CardSection>
        </Card>
      )}
    </Screen>
  );
}


export function AlertHistoryScreen({ api }: { api: ApiClient }) {
  const [items, setItems] = useState<Alert[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [detail, setDetail] = useState<Alert | null>(null);

  const load = useCallback(async (before?: string) => {
    setLoading(true);
    setLoadErr(null);
    try {
      const page = await api.listAlerts({ limit: 20, before });
      setItems((prev) => before ? [...(prev ?? []), ...page.items] : page.items);
      setNextBefore(page.next_before);
    } catch (e) {
      setLoadErr(msg(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { load(); }, [load]);

  if (detail) {
    return <AlertDetail alert={detail} onBack={() => setDetail(null)} />;
  }

  return (
    <Screen>
      <View className="gap-1 pb-2">
        <Text variant="h1">Alert History</Text>
        <Text variant="body" className="text-ink-2">
          All distress incidents and test dispatches.
        </Text>
      </View>

      {loadErr && <Note tone="invalid">{loadErr}</Note>}

      {items === null && !loadErr && (
        <Note>Loading…</Note>
      )}

      {items && items.length === 0 && (
        <Card>
          <CardSection>
            <Text variant="body" className="text-ink-2 text-center py-6">
              No alerts logged yet. All clear.
            </Text>
          </CardSection>
        </Card>
      )}

      {items && items.length > 0 && (
        <Card>
          <CardSection>
            {items.map((a, i) => (
              <View key={a.id}>
                <AlertRow alert={a} onPress={() => setDetail(a)} />
                {i < items.length - 1 && <Hairline />}
              </View>
            ))}
          </CardSection>
        </Card>
      )}

      {nextBefore && (
        <Button
          variant="secondary"
          title="Load more"
          onPress={() => load(nextBefore)}
          busy={loading}
        />
      )}
    </Screen>
  );
}
