'use client';

import type { ReactNode } from 'react';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@heroui/react';
import { Activity, ChartColumn, HeartPulse, LayoutList, LogOut, Route, ScrollText, type LucideIcon } from 'lucide-react';
import { hasRole, type Admin } from '../../api';
import { Button } from '../ui/Button';
import { ThemeToggle } from '../ui/ThemeToggle';
import { RoleChip } from './Badges';
import { HealthCommandBar } from './Health';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Active only on exactly this path (not on the pages below it). */
  end?: boolean;
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { href: '/', label: 'Triage board', icon: LayoutList, end: true },
  { href: '/routing-rules', label: 'Routing rules', icon: Route },
  { href: '/analytics', label: 'Analytics', icon: ChartColumn },
  { href: '/audit', label: 'Audit log', icon: ScrollText, adminOnly: true },
  { href: '/health', label: 'System health', icon: HeartPulse },
];

function isActive(pathname: string, item: NavItem): boolean {
  // The incident page belongs to the triage board.
  if (item.href === '/' && pathname.startsWith('/alerts/')) return true;
  return pathname === item.href || (!item.end && pathname.startsWith(`${item.href}/`));
}

function Brand() {
  return (
    <NextLink href="/" className="flex shrink-0 items-center gap-2 rounded-lg">
      <span className="grid size-8 place-items-center rounded-lg bg-anchor text-anchor-ink shadow-anchor" aria-hidden>
        <Activity size={16} strokeWidth={2} />
      </span>
      <span className="flex flex-col">
        <span className="text-lg text-ink">SilentSignal</span>
        <span className="-mt-1 text-2xs uppercase text-ink-3">Operations</span>
      </span>
    </NextLink>
  );
}

export function AppShell({ admin, onSignOut, children }: { admin: Admin; onSignOut: () => void; children: ReactNode }) {
  const pathname = usePathname();
  const items = NAV.filter((item) => !item.adminOnly || hasRole(admin.role, 'admin'));

  const links = (layout: 'rail' | 'row') =>
    items.map((item) => {
      const active = isActive(pathname, item);
      const Icon = item.icon;
      return (
        <NextLink
          key={item.href}
          href={item.href}
          aria-current={active ? 'page' : undefined}
          className={cn(
            'flex h-10 shrink-0 items-center gap-3 rounded-lg px-3 text-base transition-colors duration-200 ease-snap',
            active ? 'bg-surface-muted font-medium text-ink' : 'text-ink-2 hover:bg-surface-muted hover:text-ink',
            layout === 'rail' && 'w-full',
          )}
        >
          <Icon size={16} strokeWidth={2} className={active ? 'text-accent' : undefined} aria-hidden />
          {item.label}
        </NextLink>
      );
    });

  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-hairline bg-surface">
        <div className="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 lg:flex-nowrap lg:py-0">
          <Brand />
          <div className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:flex-1">
            <HealthCommandBar />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <span className="hidden text-sm text-ink-2 2xl:inline">{admin.email}</span>
            <span title={`Signed in as ${admin.email}`}>
              <RoleChip role={admin.role} />
            </span>
            <ThemeToggle />
            <Button tone="quiet" onPress={onSignOut} startContent={<LogOut size={16} strokeWidth={2} aria-hidden />}>
              Sign out
            </Button>
          </div>
        </div>
        <nav aria-label="Main" className="flex gap-1 overflow-x-auto border-t border-hairline px-4 py-2 lg:hidden">
          {links('row')}
        </nav>
      </header>

      <div className="flex">
        <nav
          aria-label="Main"
          className="sticky top-14 hidden h-[calc(100dvh-56px)] w-52 shrink-0 flex-col gap-1 border-r border-hairline bg-surface px-3 py-4 lg:flex"
        >
          {links('rail')}
        </nav>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 lg:px-6">
          <div className="mx-auto flex max-w-[1440px] flex-col gap-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
