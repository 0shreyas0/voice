// Calm check-in countdown for a pending alert (cancel / send now) and the quiet "Circle notified" state.
// The countdown owns its 500 ms tick, so the rest of the hub (map, wave) doesn't re-render with it.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, CardSection, Icon, IconButton, Row, Text } from '../ui';
import { Check, X } from '../ui/icons';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function CheckInCard({
  dispatchAt,
  resolving,
  onCancel,
  onSendNow,
}: {
  dispatchAt: string | null;
  resolving: boolean;
  onCancel: () => void;
  /** Omitted for the offline countdown: nothing can be sent until the phone is back online. */
  onSendNow?: () => void;
}) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, []);

  const remaining = dispatchAt != null ? Math.max(0, Math.ceil((Date.parse(dispatchAt) - Date.now()) / 1000)) : null;

  return (
    <Card accessibilityLiveRegion="polite">
      <CardSection className="gap-2">
        <Row className="justify-between">
          <Text variant="eyebrow">Check-in</Text>
          {remaining !== null ? (
            <Text variant="monoStrong" className="text-lg">
              {mmss(remaining)}
            </Text>
          ) : null}
        </Row>
        <Text variant="h3">Everything okay?</Text>
        <Text variant="small">
          {remaining === null
            ? 'Your circle will hear from you shortly.'
            : remaining > 0
              ? `Your circle will hear from you in ${mmss(remaining)}.`
              : 'Letting your circle know…'}
        </Text>
      </CardSection>
      <Row className="gap-2">
        <View className="flex-1">
          <Button nested title="I'm OK" onPress={onCancel} busy={resolving} />
        </View>
        {onSendNow ? (
          <View className="flex-1">
            <Button nested variant="secondary" title="Send now" onPress={onSendNow} disabled={resolving} />
          </View>
        ) : null}
      </Row>
      <CardSection>
        <Text variant="small" tone="ink-3">
          Saying your cancel word also cancels it.
        </Text>
      </CardSection>
    </Card>
  );
}

export function NotifiedCard({ at, onDismiss }: { at: number | null; onDismiss?: () => void }) {
  return (
    <Card accessibilityLiveRegion="polite">
      <Row className="gap-3 p-2">
        <View className="h-8 w-8 items-center justify-center rounded-full bg-accent-soft">
          <Icon as={Check} tone="accent" size={16} />
        </View>
        <View className="flex-1 gap-0.5">
          <Row className="gap-2">
            <Text variant="h3">Circle notified</Text>
            {at != null ? <Text variant="mono">{clock(at)}</Text> : null}
          </Row>
          <Text variant="small">They have the time and your location, if available.</Text>
        </View>
        {onDismiss ? <IconButton icon={X} label="Dismiss" onPress={onDismiss} tone="ink-3" className="border-0 bg-transparent" /> : null}
      </Row>
    </Card>
  );
}
