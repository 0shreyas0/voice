// Onboarding intro (before auth). Understated commute branding; the only texture is a street-grid route.
import { View } from 'react-native';
import { Button, Card, Row, RouteMotif, Screen, Text, ThemeToggle, useResponsive } from '../components/ui';

export function IntroScreen({ onCreateAccount, onLogIn }: { onCreateAccount: () => void; onLogIn: () => void }) {
  const { isDesktop } = useResponsive();

  if (isDesktop) {
    return (
      <Screen>
        <Row className="min-h-12 justify-between items-center pb-4 border-b border-hairline">
          <Row className="items-center gap-3">
            <Text variant="h3">SilentSignal</Text>
            <Text variant="eyebrow">Walk companion</Text>
          </Row>
          <ThemeToggle />
        </Row>

        <View className="flex-row items-center gap-12 w-full pt-8">
          <View className="flex-1 gap-6">
            <View className="gap-3">
              <Text variant="display" className="text-4xl">Quiet confidence on every walk</Text>
              <Text variant="body" className="text-lg leading-relaxed">
                Start a walk and SilentSignal keeps a quiet ear out. If something seems off, the people you trust hear
                from you, without you reaching for your phone.
              </Text>
            </View>

            <View className="gap-3 max-w-[340px]">
              <Button title="Create an account" size="lg" onPress={onCreateAccount} />
              <Button variant="ghost" title="I have an account · Log in" onPress={onLogIn} />
            </View>
          </View>

          <View className="w-[420px] shrink-0">
            <Card className="p-2">
              <View className="overflow-hidden rounded-xl bg-surface-muted">
                <RouteMotif height={300} />
              </View>
              <Row className="justify-between px-3 pb-2 pt-3">
                <Text variant="eyebrow">Example walk</Text>
                <Text variant="mono">0.4 mi · 8 min</Text>
              </Row>
            </Card>
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <View className="gap-2">
          <Button title="Create an account" size="lg" onPress={onCreateAccount} />
          <Button variant="ghost" title="I have an account · Log in" onPress={onLogIn} />
        </View>
      }
    >
      <Row className="min-h-12 justify-between items-center">
        <Row className="items-center gap-2">
          <Text variant="h3">SilentSignal</Text>
          <Text variant="eyebrow">Walk companion</Text>
        </Row>
        <ThemeToggle />
      </Row>

      <Card className="p-1">
        <View className="overflow-hidden rounded-xl bg-surface-muted">
          <RouteMotif height={208} />
        </View>
        <Row className="justify-between px-3 pb-2 pt-3">
          <Text variant="eyebrow">Example walk</Text>
          <Text variant="mono">0.4 mi · 8 min</Text>
        </Row>
      </Card>

      <View className="gap-3 pt-2">
        <Text variant="display">Quiet confidence on every walk</Text>
        <Text variant="body">
          Start a walk and SilentSignal keeps a quiet ear out. If something seems off, the people you trust hear
          from you, without you reaching for your phone.
        </Text>
      </View>
    </Screen>
  );
}

