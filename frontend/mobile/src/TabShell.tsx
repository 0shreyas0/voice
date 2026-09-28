// Bottom tab bar shell for the authenticated state.
// Tabs: Guard · Circle · History · Setup
// Uses lucide-react-native icons directly with color prop, plus a custom Shield SVG for Guard.
import { type ComponentType, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Text } from './components/ui';
import { cn } from './components/ui/cn';
import { useTokens } from './components/ui/tokens';
import { Clock, KeyRound, SlidersHorizontal, Users } from './components/ui/icons';

export type AppTab = 'guard' | 'codeword' | 'circle' | 'history' | 'setup';

function ShieldIcon({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type LucideComponent = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

type TabDef = {
  id: AppTab;
  label: string;
  renderIcon: (color: string, size: number) => ReactNode;
};

const TABS: TabDef[] = [
  {
    id: 'guard',
    label: 'Guard',
    renderIcon: (c, s) => <ShieldIcon color={c} size={s} />,
  },
  {
    id: 'codeword',
    label: 'Codeword',
    renderIcon: (c, s) => <KeyRound size={s} color={c} strokeWidth={1.75} />,
  },
  {
    id: 'circle',
    label: 'Circle',
    renderIcon: (c, s) => <Users size={s} color={c} strokeWidth={1.75} />,
  },
  {
    id: 'history',
    label: 'History',
    renderIcon: (c, s) => <Clock size={s} color={c} strokeWidth={1.75} />,
  },
  {
    id: 'setup',
    label: 'Setup',
    renderIcon: (c, s) => <SlidersHorizontal size={s} color={c} strokeWidth={1.75} />,
  },
];

export function TabShell({
  active,
  onTabChange,
  children,
}: {
  active: AppTab;
  onTabChange: (tab: AppTab) => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const tokens = useTokens();

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-1">{children}</View>

      <View
        className="flex-row border-t border-hairline bg-surface"
        style={{ paddingBottom: Math.max(insets.bottom, 8) }}
      >
        {TABS.map(({ id, label, renderIcon }) => {
          const isActive = active === id;
          const iconColor = isActive ? tokens.accent : tokens['ink-3'];
          return (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: isActive }}
              onPress={() => onTabChange(id)}
              className="flex-1 items-center justify-center pt-2.5 pb-1 gap-1"
            >
              {renderIcon(iconColor, 22)}
              <Text
                variant="eyebrow"
                className={cn(isActive ? 'text-accent' : 'text-ink-3')}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
