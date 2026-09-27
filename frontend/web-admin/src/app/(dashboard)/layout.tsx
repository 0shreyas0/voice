'use client';

import { useEffect, type ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { AppShell } from '../../components/domain/AppShell';
import { HealthProvider } from '../../components/domain/Health';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { session, signOut, updateAdmin } = useAuth();

  // Re-read the account once per load so the role shown (and the UI gates) match the server.
  useEffect(() => {
    api.me().then(updateAdmin).catch(() => undefined);
  }, [updateAdmin]);

  if (!session) redirect('/login');

  return (
    <HealthProvider>
      <AppShell admin={session.admin} onSignOut={() => signOut()}>
        {children}
      </AppShell>
    </HealthProvider>
  );
}
