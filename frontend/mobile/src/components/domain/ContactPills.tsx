// Trusted contacts as a quiet pill row (GET /api/contacts).
import { ScrollView, View } from 'react-native';
import type { Contact } from '../../api/client';
import { Text } from '../ui';

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

export function ContactPills({ contacts }: { contacts: Contact[] | null }) {
  if (contacts === null) return <Text variant="small" tone="ink-3">Loading your circle…</Text>;
  if (contacts.length === 0) return <Text variant="small">No one in your circle yet. Add someone in Setup.</Text>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      {contacts.map((c) => (
        <View
          key={c.id}
          accessible
          accessibilityLabel={c.name}
          className="h-10 flex-row items-center gap-2 rounded-full border border-hairline bg-surface pl-1 pr-3"
        >
          <View className="h-8 w-8 items-center justify-center rounded-full bg-surface-muted">
            <Text variant="monoStrong" className="text-xs">
              {initials(c.name)}
            </Text>
          </View>
          <Text variant="label">{c.name.trim().split(/\s+/)[0]}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
