import React, { createContext, useContext, useEffect, useState, useCallback, useRef, type ReactNode } from 'react';
import { Uniwind } from 'uniwind';
import { loadStoredTheme, saveStoredTheme, type AppTheme } from '../storage';

interface ThemeContextValue {
  theme: AppTheme;
  isDark: boolean;
  toggleTheme: () => void;
  setTheme: (theme: AppTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  isDark: false,
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children, onRestored }: { children: ReactNode; onRestored?: () => void }) {
  const [theme, setThemeState] = useState<AppTheme>('light');
  const onRestoredRef = useRef(onRestored);
  onRestoredRef.current = onRestored;

  useEffect(() => {
    loadStoredTheme().then((saved) => {
      setThemeState(saved);
      Uniwind.setTheme(saved);
      onRestoredRef.current?.();
    });
  }, []);

  const setTheme = useCallback((next: AppTheme) => {
    setThemeState(next);
    Uniwind.setTheme(next);
    saveStoredTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
