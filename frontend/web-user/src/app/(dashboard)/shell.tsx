'use client';

import { useEffect, type ReactNode } from 'react';
import { redirect, usePathname } from 'next/navigation';
import Link from 'next/link';
import { api } from '../../api';
import { useAuth } from '../../auth';
import StatusHeader from '../../components/StatusHeader';

function IconHistory() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 5v3.5l2 2" />
    </svg>
  );
}
function IconContacts() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="5.5" r="2.5" />
      <path d="M1.5 13c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
      <path d="M11 4.5a2 2 0 0 1 0 4M13.5 13c0-1.8-1-3.2-2.5-3.7" />
    </svg>
  );
}
function IconSettings() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="1.75" />
      <path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" />
    </svg>
  );
}
function IconBrand() {
  return (
    <svg viewBox="0 0 14 14" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
      <path d="M2 9 Q4 4 7 7 Q10 10 12 5" />
    </svg>
  );
}

const NAV = [
  { href: '/alerts', label: 'Alert history', icon: <IconHistory /> },
  { href: '/contacts', label: 'Trusted contacts', icon: <IconContacts /> },
  { href: '/settings', label: 'Safety settings', icon: <IconSettings /> },
];

function initials(name: string | undefined) {
  if (!name) return '?';
  return name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2);
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { session, signOut, updateUser } = useAuth();
  const pathname = usePathname();

  useEffect(() => {
    api.me().then(updateUser).catch(() => undefined);
  }, [updateUser]);

  // Redirecting during render means the effect above never runs signed out (an unauthenticated
  // /me would 401 and show "Your session has ended" to someone who never signed in).
  if (!session) redirect('/login');

  const userName = session.user.name;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>

      {/* Desktop sidebar */}
      <aside className="sidebar">
        <Link href="/alerts" className="brand">
          <span className="brand-icon" aria-hidden="true"><IconBrand /></span>
          SilentSignal
        </Link>

        <span className="sidebar-section">Navigation</span>
        {NAV.map(({ href, label, icon }) => {
          const isActive = pathname === href || (href !== '/alerts' && pathname.startsWith(href));
          return (
            <Link key={href} href={href} className={`nav-link${isActive ? ' active' : ''}`}>
              {icon}
              {label}
            </Link>
          );
        })}

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <span className="sidebar-avatar" aria-hidden="true">{initials(userName)}</span>
            <span className="sidebar-user-name">{userName}</span>
          </div>
          <button
            type="button"
            className="ghost"
            style={{ width: '100%', justifyContent: 'flex-start', marginTop: '0.25rem', fontSize: '0.8rem', padding: '0.35rem 0.5rem' }}
            onClick={() => signOut()}
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="mobile-header">
        <Link href="/alerts" className="brand" style={{ marginBottom: 0 }}>
          <span className="brand-icon" aria-hidden="true"><IconBrand /></span>
          SilentSignal
        </Link>
        <button type="button" className="ghost sm" onClick={() => signOut()}>
          Sign out
        </button>
      </header>

      {/* Main content */}
      <main id="main" className="content" tabIndex={-1}>
        <StatusHeader />
        <div className="content-inner">
          {children}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="mobile-nav" aria-label="Main">
        {NAV.map(({ href, label, icon }) => {
          const isActive = pathname === href || (href !== '/alerts' && pathname.startsWith(href));
          return (
            <Link key={href} href={href} className={`mobile-nav-item${isActive ? ' active' : ''}`}>
              {icon}
              <span>{label.split(' ')[0]}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
