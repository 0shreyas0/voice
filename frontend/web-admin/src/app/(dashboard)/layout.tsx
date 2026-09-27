'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { redirect, usePathname } from 'next/navigation';
import { api, hasRole } from '../../api';
import { useAuth } from '../../auth';
import { RoleBadge } from '../../components/Badges';

/** Nav link marked active on its own page; without `end`, also on the pages below it. */
function NavLink({ href, end = false, children }: { href: string; end?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || (!end && pathname.startsWith(`${href}/`));
  return (
    <Link href={href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>
      {children}
    </Link>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const { session, signOut, updateAdmin } = useAuth();
  const role = session?.admin.role;

  // Re-read the account once per load so the role shown (and the UI gates) match the server.
  useEffect(() => {
    api.me().then(updateAdmin).catch(() => undefined);
  }, [updateAdmin]);

  if (!session) redirect('/login');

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
            <NavLink href="/" end>
              Active alerts
            </NavLink>
            <NavLink href="/routing-rules">Routing rules</NavLink>
            <NavLink href="/analytics">Analytics</NavLink>
            {hasRole(role, 'admin') && <NavLink href="/audit">Audit log</NavLink>}
            <NavLink href="/health">System health</NavLink>
          </nav>
          <div className="header-user">
            <span>{session.admin.email}</span>
            {role && <RoleBadge role={role} />}
            <button type="button" className="secondary small" onClick={() => signOut()}>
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
