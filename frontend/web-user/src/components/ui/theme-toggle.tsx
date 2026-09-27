'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
import { Button } from './button';
import { cx } from './cx';

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        className={cx(
          'size-9 rounded-medium border border-hairline bg-surface/50 opacity-40',
          className,
        )}
        aria-hidden="true"
      />
    );
  }

  const isDark = resolvedTheme === 'dark';

  return (
    <Button
      tone="ghost"
      isIconOnly
      size="sm"
      className={cx(
        'size-9 border border-hairline bg-surface text-ink-2 hover:bg-surface-muted hover:text-ink',
        className,
      )}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onPress={() => setTheme(isDark ? 'light' : 'dark')}
    >
      {isDark ? (
        <Sun className="size-4 text-accent" aria-hidden="true" />
      ) : (
        <Moon className="size-4 text-ink-2" aria-hidden="true" />
      )}
    </Button>
  );
}
