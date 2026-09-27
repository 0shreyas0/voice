'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { HeroUIProvider } from '@heroui/react';
import { ThemeProvider } from 'next-themes';
import { AuthProvider } from '../auth';

/** Theme follows the OS (no toggle), HeroUI links route through Next, then the session context. */
export function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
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
