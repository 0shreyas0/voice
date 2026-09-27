'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { HeroUIProvider } from '@heroui/react';
import { AuthProvider } from '../auth';

export default function Providers({ children }: { children: ReactNode }) {
  const router = useRouter();
  return (
    // reducedMotion="user": framer-motion animations honour prefers-reduced-motion.
    <HeroUIProvider navigate={router.push} reducedMotion="user" disableRipple>
      <AuthProvider>{children}</AuthProvider>
    </HeroUIProvider>
  );
}
