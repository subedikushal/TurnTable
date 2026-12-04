'use client';

import {
  BarChart3,
  CheckSquare,
  ChevronDown,
  Download,
  Home,
  Plus,
  Receipt,
  Share,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useHousehold } from './household-context';
import { usePwa } from './pwa-provider';
import { BrandMark, MemberAvatar } from './ui/avatar';

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/tasks', label: 'Tasks', icon: CheckSquare },
  { href: '/expenses', label: 'Expenses', icon: Receipt },
  { href: '/insights', label: 'Insights', icon: BarChart3 },
  { href: '/household', label: 'Household', icon: Users },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, households, activeHousehold, selectHousehold, pendingInboxCount } = useHousehold();
  const {
    isOnline,
    isStandalone,
    isIos,
    canPromptInstall,
    installDismissed,
    dismissInstallBanner,
    triggerInstall,
  } = usePwa();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const isNavActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href);

  const showInstallHint = !isStandalone && !installDismissed && (canPromptInstall || isIos);

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Desktop Left Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] lg:flex">
        <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
          <BrandMark size={30} />
          <div className="min-w-0">
            <span className="block text-[15px] font-semibold tracking-[-0.02em]">TurnTable</span>
            <span className="block text-[11px] text-[var(--ink-muted)]">
              Shared living, simplified
            </span>
          </div>
        </div>

        {/* Household Switcher */}
        {activeHousehold && (
          <div className="relative px-4 pb-4">
            <button
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-left transition hover:border-[var(--border-strong)]"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                  {activeHousehold.household.name}
                </p>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {activeHousehold.household.currency} ·{' '}
                  {activeHousehold.membership.role === 'OWNER' ? 'Owner' : 'Member'}
                </p>
              </div>
              {households.length > 1 && (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
              )}
            </button>
            {switcherOpen && households.length > 1 && (
              <div className="absolute inset-x-4 top-[58px] z-40 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1.5 shadow-lg">
                {households.map((item) => (
                  <button
                    key={item.household.id}
                    type="button"
                    onClick={() => {
                      selectHousehold(item.household.id);
                      setSwitcherOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      item.household.id === activeHousehold.household.id
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]'
                        : 'text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span className="truncate">{item.household.name}</span>
                    <span className="text-[10px] uppercase opacity-70">{item.membership.role}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Primary Nav */}
        <nav aria-label="Main navigation" className="flex-1 space-y-1 px-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.1 : 1.75} />
                  {item.label}
                </span>
                {item.href === '/tasks' && pendingInboxCount > 0 && (
                  <span className="tabular-nums rounded-full bg-[var(--warn)] px-2 py-0.5 text-[11px] font-semibold text-white">
                    {pendingInboxCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Quick Action & User Footer */}
        <div className="space-y-3 border-t border-[var(--border-hairline)] p-4">
          <Link href="/expenses?new=1" className="tt-btn-primary w-full">
            <Plus className="h-4 w-4" />
            Log expense
          </Link>
          {me && (
            <Link
              href="/profile"
              className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 transition hover:bg-[var(--bg-subtle)]"
            >
              <MemberAvatar
                name={me.user.display_name}
                seed={me.user.id}
                avatarUrl={me.user.avatar_url}
                size="sm"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[var(--ink-primary)]">
                  {me.user.display_name}
                </p>
                <p className="truncate text-[11px] text-[var(--ink-muted)]">
                  {me.user.email ?? 'Profile & avatar'}
                </p>
              </div>
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Sticky Header */}
      <header className="pt-safe sticky top-0 z-30 border-b border-[var(--border-hairline)] bg-[color-mix(in_srgb,var(--bg-canvas)_86%,transparent)] backdrop-blur-md lg:hidden">
        <div className="flex h-14 items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark size={26} />
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={() => households.length > 1 && setSwitcherOpen((v) => !v)}
                className="flex items-center gap-1.5 text-left"
              >
                <span className="truncate text-[15px] font-semibold tracking-[-0.02em]">
                  {activeHousehold?.household.name ?? 'TurnTable'}
                </span>
                {households.length > 1 && (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                )}
              </button>
              {switcherOpen && households.length > 1 && (
                <div className="absolute left-0 top-9 z-40 w-56 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1.5 shadow-xl">
                  {households.map((item) => (
                    <button
                      key={item.household.id}
                      type="button"
                      onClick={() => {
                        selectHousehold(item.household.id);
                        setSwitcherOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                        item.household.id === activeHousehold?.household.id
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-ink)]'
                          : 'text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <span className="truncate">{item.household.name}</span>
                      <span className="text-[10px] uppercase opacity-70">
                        {item.membership.role}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {me && (
              <Link
                href="/profile"
                aria-label="Open profile and avatar settings"
                className="flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95"
              >
                <MemberAvatar
                  name={me.user.display_name}
                  seed={me.user.id}
                  avatarUrl={me.user.avatar_url}
                  size="sm"
                />
              </Link>
            )}
            <Link
              href="/expenses?new=1"
              aria-label="Log shared expense"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm active:scale-95"
            >
              <Plus className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="lg:pl-64">
        {/* Offline Banner */}
        {!isOnline && (
          <div className="flex items-center justify-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--warn-soft)] px-4 py-2 text-xs font-medium text-[var(--warn-ink)]">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Offline · Showing cached data. Reconnect to save changes.</span>
          </div>
        )}

        {/* Subtle Mobile PWA Install Banner */}
        {showInstallHint && (
          <div className="mx-auto max-w-5xl px-4 pt-3 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs">
              <div className="flex items-center gap-3">
                <BrandMark size={24} />
                <div>
                  <p className="font-semibold text-[var(--ink-primary)]">
                    Install TurnTable on your home screen
                  </p>
                  <p className="text-[var(--ink-secondary)]">
                    {canPromptInstall ? (
                      'One tap for full-screen mobile access and instant launch.'
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        Tap <Share className="inline h-3 w-3" /> Share, then “Add to Home Screen”.
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {canPromptInstall && (
                  <button
                    type="button"
                    onClick={() => void triggerInstall()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" /> Install
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissInstallBanner}
                  aria-label="Dismiss install banner"
                  className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto max-w-5xl px-4 pt-5 pb-[calc(6rem+var(--safe-bottom))] sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Persistent Frosted Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-hairline)] bg-[color-mix(in_srgb,var(--bg-surface)_90%,transparent)] backdrop-blur-lg lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 px-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition ${
                  active ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                    active ? 'bg-[var(--accent-soft)]' : ''
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.2 : 1.75} />
                  {item.href === '/tasks' && pendingInboxCount > 0 && (
                    <span className="absolute right-2 top-0.5 h-2 w-2 rounded-full bg-[var(--warn)] ring-2 ring-[var(--bg-surface)]" />
                  )}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
