// The one stroked icon set (lucide). Import glyphs per icon from ./icons so only those are bundled.
import type { LucideIcon } from 'lucide-react-native';
import { useTokens, type Tone } from './tokens';

export function Icon({
  as: Glyph,
  tone = 'ink-2',
  size = 20,
  strokeWidth = 1.75,
}: {
  as: LucideIcon;
  tone?: Tone;
  size?: number;
  strokeWidth?: number;
}) {
  const t = useTokens();
  return <Glyph size={size} color={t[tone]} strokeWidth={strokeWidth} />;
}
