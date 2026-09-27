'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { HeroUIProvider } from '@heroui/react';
import { ThemeProvider } from 'next-themes';
import { AuthProvider } from '../auth';

export default function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      storageKey="silentsignal.admin.theme"
      disableTransitionOnChange
    >
      <HeroUIProvider navigate={router.push} reducedMotion="user" disableRipple>
        <AuthProvider>{children}</AuthProvider>
      </HeroUIProvider>
    </ThemeProvider>
  );
}

