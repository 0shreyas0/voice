// Collapsed-by-default section (HeroUI Native Accordion), e.g. the Developer tools on the hub.
import type { ReactNode } from 'react';
import { Accordion } from 'heroui-native';
import { tapHaptic } from './haptics';
import { Text } from './Text';
import { useTokens } from './tokens';

export function Disclosure({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  const t = useTokens();
  return (
    <Accordion
      selectionMode="single"
      hideSeparator
      className="rounded-2xl border border-hairline bg-surface"
      onValueChange={() => tapHaptic()}
    >
      <Accordion.Item value="section">
        <Accordion.Trigger className="min-h-12 px-4! py-3!">
          <Text variant="label" className="flex-1">
            {title}
          </Text>
          {meta ? <Text variant="mono">{meta}</Text> : null}
          <Accordion.Indicator iconProps={{ color: t['ink-3'], size: 16 }} />
        </Accordion.Trigger>
        <Accordion.Content className="gap-3 px-4! pb-4!">{children}</Accordion.Content>
      </Accordion.Item>
    </Accordion>
  );
}
