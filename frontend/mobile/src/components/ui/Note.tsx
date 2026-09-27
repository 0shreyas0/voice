// One-line status / error text. Renders nothing when empty. API `detail` strings go here verbatim.
import { Text } from './Text';

export function Note({ children, tone = 'neutral' }: { children?: string | null; tone?: 'neutral' | 'invalid' | 'accent' }) {
  if (!children || !children.trim()) return null;
  return (
    <Text
      variant="small"
      tone={tone === 'invalid' ? 'invalid' : tone === 'accent' ? 'accent' : 'ink-2'}
      accessibilityLiveRegion="polite"
    >
      {children}
    </Text>
  );
}
