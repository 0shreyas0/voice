'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { HeroUIProvider } from '@heroui/react';
import { ThemeProvider } from 'next-themes';
import { AuthProvider } from '../auth';

/** Two themes (light/dark), light is default, persisted in local storage with hydration guard. */
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      storageKey="silentsignal.theme"
      disableTransitionOnChange
    >
      <HeroUIProvider
        navigate={(href) => router.push(href)}
        disableRipple
        reducedMotion="user"
        labelPlacement="outside-top"
      >
        <AuthProvider>{children}</AuthProvider>
      </HeroUIProvider>
    </ThemeProvider>
  );
}
