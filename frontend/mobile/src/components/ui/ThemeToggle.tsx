import React from 'react';
import { Pressable } from 'react-native';
import { Moon, Sun } from 'lucide-react-native';
import { useAppTheme } from '../../context/ThemeContext';
import { useTokens } from './tokens';

export function ThemeToggle({ size = 20 }: { size?: number }) {
  const { isDark, toggleTheme } = useAppTheme();
  const t = useTokens();

  return (
    <Pressable
      onPress={toggleTheme}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      hitSlop={10}
      style={{
        padding: 8,
        borderRadius: 9999,
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isDark ? (
        <Sun size={size} color={t.accent} />
      ) : (
        <Moon size={size} color={t['ink-2']} />
      )}
    </Pressable>
  );
}
