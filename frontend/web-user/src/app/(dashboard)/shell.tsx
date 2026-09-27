'use client';

import { useEffect, type ReactNode } from 'react';
import { redirect, usePathname } from 'next/navigation';
import NextLink from 'next/link';
import { History, House, LogOut, MapPinned, SlidersHorizontal, Users } from 'lucide-react';
import { api } from '@/api';
import { useAuth } from '@/auth';
import BrandMark from '@/components/domain/BrandMark';
import { ProtectionStatusProvider } from '@/components/domain/ProtectionStatus';
import StatusHeader from '@/components/domain/StatusHeader';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/cx';
import { ThemeToggle } from '@/components/ui/theme-toggle';

const NAV = [
  { href: '/', label: 'Home', short: 'Home', icon: House },
  { href: '/safe-places', label: 'Safe places', short: 'Places', icon: MapPinned },
  { href: '/alerts', label: 'Alert history', short: 'Alerts', icon: History },
  { href: '/contacts', label: 'Trusted contacts', short: 'Contacts', icon: Users },
  { href: '/settings', label: 'Safety settings', short: 'Settings', icon: SlidersHorizontal },
];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

function initials(name: string | undefined) {
  if (!name) return '?';
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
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
    <ProtectionStatusProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-medium focus:bg-surface focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-hairline bg-surface px-4 py-6 lg:flex">
        <NextLink href="/" className="mb-6 rounded-medium px-2 py-1">
          <BrandMark />
        </NextLink>

        <div className="mb-2 px-3 text-2xs font-semibold uppercase tracking-wider text-ink-3">
          Navigation
        </div>

        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <NextLink
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex h-10 items-center justify-between rounded-medium px-3 text-medium transition-colors duration-200 ease-calm',
                  active ? 'bg-surface-muted font-medium text-ink' : 'text-ink-2 hover:bg-surface-muted hover:text-ink',
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon aria-hidden="true" className={cx('size-4', active ? 'text-route' : 'text-ink-3')} />
                  <span>{label}</span>
                </div>
                {active && <span className="size-1.5 rounded-full bg-route" />}
              </NextLink>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3 border-t border-hairline pt-4">
          <div className="flex items-center justify-between rounded-medium bg-surface-muted/60 p-2.5">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-live animate-pulse" />
              <span className="text-2xs font-medium uppercase tracking-wider text-ink-2">Engine Ready</span>
            </div>
            <span className="text-2xs font-mono text-ink-3">v1.0</span>
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-muted font-mono text-small text-ink-2"
              >
                {initials(userName)}
              </span>
              <span className="truncate text-small font-medium text-ink">{userName}</span>
            </div>
            <ThemeToggle />
          </div>

          <Button tone="ghost" className="justify-start px-2" startContent={<LogOut aria-hidden="true" className="size-4" />} onPress={() => signOut()}>
            Sign out
          </Button>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col lg:pl-64">
        {/* Mobile top bar */}
        <div className="flex h-14 items-center justify-between border-b border-hairline bg-surface px-4 lg:hidden">
          <NextLink href="/" className="rounded-medium">
            <BrandMark />
          </NextLink>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button tone="ghost" isIconOnly aria-label="Sign out" onPress={() => signOut()}>
              <LogOut aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>

        {/* Persistent protection status */}
        <header className="sticky top-0 z-20 border-b border-hairline bg-surface/90 backdrop-blur-md">
          <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1560px] px-4 py-2 sm:px-6 lg:px-8">
            <StatusHeader />
          </div>
        </header>

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl 2xl:max-w-[1560px] flex-1 px-4 pt-6 pb-24 outline-none sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-hairline bg-surface lg:hidden">
        {NAV.map(({ href, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <NextLink
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'flex h-16 flex-col items-center justify-center gap-1 text-tiny font-medium',
                active ? 'text-route' : 'text-ink-2',
              )}
            >
              <Icon aria-hidden="true" className="size-5" />
              {short}
            </NextLink>
          );
        })}
      </nav>
    </ProtectionStatusProvider>
  );
}
