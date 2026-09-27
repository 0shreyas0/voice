'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { api, hasRole } from '../../api';
import { useAuth } from '../../auth';
import { RoleBadge } from '../../components/Badges';

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { session, signOut, updateAdmin } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const role = session?.admin.role;

  useEffect(() => {
    if (!session) {
      router.replace('/login');
    }
  }, [session, router]);

  useEffect(() => {
    if (session) {
      api.me().then(updateAdmin).catch(() => undefined);
    }
  }, [session, updateAdmin]);

  if (!session) return null;

  const navItems = [
    { href: '/', label: 'Active alerts', exact: true },
    { href: '/routing-rules', label: 'Routing rules' },
    { href: '/analytics', label: 'Analytics' },
    ...(hasRole(role, 'admin') ? [{ href: '/audit', label: 'Audit log' }] : []),
    { href: '/health', label: 'System health' },
  ];

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="app-header-inner">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            SilentSignal <span className="brand-sub">Operations</span>
          </Link>
          <nav className="nav" aria-label="Main">
            {navItems.map((item) => {
              const isActive = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + '/');
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={isActive ? 'active' : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="header-user">
            <span>{session.admin.email}</span>
            {role && <RoleBadge role={role} />}
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                signOut();
                router.replace('/login');
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </>
  );
}
