'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { api } from '@/lib/client';
import { Modal } from './ui';
import { useToast, type ToastAction } from './toast';
import { Logo } from './logo';
import { InspectorProvider } from './inspector';
import { CommandPalette } from './command-palette';
import { AddTransaction } from './add-transaction';
import { NavIcon, type NavIconKey } from './icons';
import type { Expense } from '@/lib/types';

/*
 * Categories live inside Settings, and the old Peers screen merged into
 * People — a person and a peer were always the same entity, so two screens
 * meant two places to look for one contact.
 */
/*
 * NAVIGATION, SORTED BY TIME HORIZON
 * ----------------------------------
 * The old list was named after things — transactions, investments, analytics —
 * but nobody opens a money app thinking "I would like to look at some
 * analytics". They arrive with a question, and the questions sort by horizon:
 * now, this month, all time, ahead.
 *
 * Two groups: what you RECORD, and what you UNDERSTAND. The labels do real
 * work — they are the only place the app says out loud that it has an in-side
 * and an out-side.
 */
type NavItem = { href: string; label: string; short: string; icon: NavIconKey; group?: string };

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', short: 'Home', icon: 'dashboard' },

  { href: '/expenses', label: 'Transactions', short: 'Ledger', icon: 'ledger', group: 'Record' },
  { href: '/income', label: 'Income', short: 'Income', icon: 'cash' },
  { href: '/people', label: 'People', short: 'People', icon: 'people' },

  { href: '/analytics/month', label: 'This month', short: 'Month', icon: 'analytics', group: 'Understand' },
  { href: '/goals', label: 'Goals', short: 'Goals', icon: 'target' },
];

/*
 * Five slots, eight destinations. Monthly and Lifetime fold into one Insights
 * tab with a segmented control at the top of the page — no new navigation
 * idea, just the segmented switch the app already teaches on the add sheet.
 * Income and Settings live in the mobile header.
 */
const MOBILE_TABS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', short: 'Home', icon: 'dashboard' },
  { href: '/expenses', label: 'Transactions', short: 'Ledger', icon: 'ledger' },
  { href: '/analytics/month', label: 'This month', short: 'Month', icon: 'analytics' },
  { href: '/goals', label: 'Goals', short: 'Goals', icon: 'target' },
  { href: '/people', label: 'People', short: 'People', icon: 'people' },
];

/* The laptop dock carries every destination the old sidebar did, in one row. */
const DESK_TABS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', short: 'Home', icon: 'dashboard' },
  { href: '/expenses', label: 'Transactions', short: 'Ledger', icon: 'ledger' },
  { href: '/income', label: 'Income', short: 'Income', icon: 'cash' },
  { href: '/people', label: 'People', short: 'People', icon: 'people' },
  { href: '/analytics/month', label: 'This month', short: 'Month', icon: 'analytics' },
  { href: '/goals', label: 'Goals', short: 'Goals', icon: 'target' },
  { href: '/settings', label: 'Settings', short: 'Settings', icon: 'settings' },
];

type ShellCtx = {
  openAdd: (existing?: Expense) => void;
  /** Put money straight into one goal: amount, date, note, done. */
  openGoalAdd: (goal: { id: string; name: string }) => void;
  /** Take money back out of a goal. */
  openGoalWithdraw: (goal: { id: string; name: string; savedMinor: number }) => void;
  toast: (message: string, tone?: 'success' | 'error', action?: ToastAction) => void;
};

const Ctx = createContext<ShellCtx>({ openAdd: () => {}, openGoalAdd: () => {}, openGoalWithdraw: () => {}, toast: () => {} });

export const useShell = () => useContext(Ctx);

export function AppShell({ user, children }: { user: { name: string; email: string }; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | undefined>();
  const [goalTarget, setGoalTarget] = useState<{ id: string; name: string; withdraw?: boolean; savedMinor?: number } | undefined>();

  /* A sheet that survives a route change is a sheet floating over the wrong
     screen. Anything inside it that navigates — "Add an income source", say —
     should hand the user the page it promised, not the page behind glass. */
  useEffect(() => {
    setAddOpen(false);
  }, [pathname]);
  // Toasts are owned by a provider above this, so the inspector can raise one
  // without importing the shell back.
  const toast = useToast();

  const openAdd = useCallback((existing?: Expense) => {
    setEditing(existing);
    setGoalTarget(undefined);
    setAddOpen(true);
  }, []);
  const openGoalWithdraw = useCallback((goal: { id: string; name: string; savedMinor: number }) => {
    setEditing(undefined);
    setGoalTarget({ ...goal, withdraw: true });
    setAddOpen(true);
  }, []);
  const openGoalAdd = useCallback((goal: { id: string; name: string }) => {
    setEditing(undefined);
    setGoalTarget(goal);
    setAddOpen(true);
  }, []);

  // Desktop shortcut: "n" anywhere outside an input opens Add transaction.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n') {
        e.preventDefault();
        openAdd();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openAdd]);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  /* Insights covers both analytics routes, so the tab lights up for either. */
  const activeTab = MOBILE_TABS.findIndex((t) =>
    t.href === '/analytics/month' ? isActive('/analytics') : isActive(t.href),
  );

  const deskActive = DESK_TABS.findIndex((t) =>
    t.href === '/analytics/month' ? pathname.startsWith('/analytics/month') : isActive(t.href),
  );

  const openSearch = () =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));

  return (
    <Ctx.Provider value={{ openAdd, openGoalAdd, openGoalWithdraw, toast }}>
      <InspectorProvider>
        <div className="flex min-h-dvh">
          <div className="flex-1 min-w-0 flex flex-col">
            {/* Mobile header. Genuinely sticky now that the page is not a
                scroll container — see overflow-x: clip in globals.css. */}
            <header
              className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-3 px-4 h-14 border-b"
              /*
               * Opaque, not translucent-and-blurred. backdrop-filter on a
               * fixed element makes the compositor re-sample everything behind
               * it on every frame of scroll — on a phone that is a permanent
               * tax on the main thread, paid hardest right where taps land.
               */
              style={{
                borderColor: 'var(--border)',
                background: 'var(--bg)',
                paddingTop: 'env(safe-area-inset-top)',
                height: 'calc(3.5rem + env(safe-area-inset-top))',
              }}
            >
              <Link href="/dashboard" aria-label="Money Flow home" className="flex items-center h-11 pr-3 -my-1">
                <Logo height={19} />
              </Link>
              <div className="flex items-center -mr-2">
                <button
                  onClick={openSearch}
                  aria-label="Search"
                  className="w-11 h-11 flex items-center justify-center rounded-full"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden>
                    <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                    <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
                <Link
                  href="/settings"
                  aria-label="Settings"
                  className="w-11 h-11 flex items-center justify-center rounded-full"
                  style={{ color: isActive('/settings') ? 'var(--accent)' : 'var(--text-muted)' }}
                >
                  <NavIcon name="settings" size={19} />
                </Link>
              </div>
            </header>

            {/*
              DESKTOP TOP BAR.
              Search used to live in the sidebar and there was no header at all
              above 1024px, so the content column started hard against the top
              of the viewport. Obsidian puts a persistent bar there: search,
              then the account controls. It is `sticky`, not `fixed`, so it
              participates in the column and needs no offset compensating for
              it anywhere else.
            */}
            <header
              className="hidden lg:flex sticky top-0 z-30 items-center justify-between gap-4 px-8 h-16 border-b"
              style={{
                borderColor: 'var(--border)',
                background: 'color-mix(in oklab, var(--bg) 80%, transparent)',
                backdropFilter: 'blur(16px)',
              }}
            >
              <Link href="/dashboard" className="flex items-center shrink-0" aria-label="Money Flow home">
                <Logo height={24} />
              </Link>

              <button
                onClick={openSearch}
                className="flex items-center gap-2.5 h-9 pl-3.5 pr-2 rounded-full w-full max-w-md text-left transition-colors"
                style={{ background: 'var(--surface)', color: 'var(--text-muted)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden className="shrink-0">
                  <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <span className="flex-1 text-[13px]">Quick search…</span>
                <kbd
                  className="text-[11px] font-semibold px-1.5 py-0.5 rounded"
                  style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}
                >
                  ⌘K
                </kbd>
              </button>

              <div className="flex items-center gap-2">
                <span
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold"
                  style={{ background: 'var(--brass)', color: 'var(--on-brass)' }}
                  title={user.name}
                >
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
              </div>
            </header>

            <main className="flex-1 w-full app-grid">
              <div className="px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-32 max-w-[1600px] w-full mx-auto">
                {children}
              </div>
            </main>
          </div>

          {/*
            Mobile dock. A floating pill rather than a bar fixed to the edge:
            the active tab is marked by a thumb that slides between slots, and
            Add is a round button beside the pill — still the largest target
            on screen, and still not costing a tab.
          */}
          <nav className="dock dock-mobile" aria-label="Primary">
            <div className="dock-pill" style={{ ['--n' as string]: 5 }}>
              <span
                className="dock-thumb"
                aria-hidden
                style={{
                  transform: `translateX(${Math.max(0, activeTab) * 100}%)`,
                  opacity: activeTab < 0 ? 0 : 1,
                }}
              />
              {MOBILE_TABS.map((item, i) => (
                <MobileTab key={item.href} {...item} active={i === activeTab} />
              ))}
            </div>
            <button onClick={() => openAdd()} aria-label="Add transaction" className="dock-add">
              <NavIcon name="plus" size={24} />
            </button>
          </nav>

          {/* Laptop dock: the same floating pill, with every destination in it. */}
          <nav className="dock dock-desktop" aria-label="Primary">
            <div className="dock-pill" style={{ ['--n' as string]: DESK_TABS.length }}>
              <span
                className="dock-thumb"
                aria-hidden
                style={{
                  transform: `translateX(${Math.max(0, deskActive) * 100}%)`,
                  opacity: deskActive < 0 ? 0 : 1,
                }}
              />
              {DESK_TABS.map((item, i) => (
                <MobileTab key={item.href} {...item} active={i === deskActive} />
              ))}
            </div>
            <button onClick={() => openAdd()} aria-label="Add transaction (N)" title="Add transaction (N)" className="dock-add">
              <NavIcon name="plus" size={24} />
            </button>
          </nav>
        </div>

        <Modal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          title={editing ? 'Edit transaction' : goalTarget ? (goalTarget.withdraw ? `Take out of ${goalTarget.name}` : `Add to ${goalTarget.name}`) : 'Add transaction'}
          wide={!!editing}
        >
          <AddTransaction
            key={editing?.id ?? (goalTarget ? `${goalTarget.id}${goalTarget.withdraw ? '-out' : ''}` : 'new')}
            existing={editing}
            goal={goalTarget}
            onSaved={(msg, keepOpen) => {
              if (msg) toast(msg);
              if (!keepOpen) setAddOpen(false);
            }}
            onDeleted={() => setAddOpen(false)}
          />
        </Modal>

        <CommandPalette onAdd={() => openAdd()} />
      </InspectorProvider>
    </Ctx.Provider>
  );
}

function MobileTab({
  href,
  short,
  icon,
  active,
}: {
  href: string;
  short: string;
  icon: NavIconKey;
  active: boolean;
}) {
  return (
    <Link href={href} aria-current={active ? 'page' : undefined} className="block">
      <TabBody short={short} icon={icon} active={active} />
    </Link>
  );
}

/**
 * The tab's own appearance, inside the Link so it can read the navigation's
 * pending state.
 *
 * A route change waits on the server, and until it lands nothing on screen had
 * changed — the tap looked ignored, so people tapped again. This colours the
 * tab the moment the navigation starts, which is the frame the thumb lifts.
 */
function TabBody({ short, icon, active }: { short: string; icon: NavIconKey; active: boolean }) {
  const { pending } = useLinkStatus();
  return (
    <span
      className="relative flex flex-col items-center justify-center gap-0.5 h-[3.25rem] text-[10px] font-semibold tracking-wide transition-colors"
      style={{
        color: active || pending ? 'var(--accent)' : 'var(--text-muted)',
        transitionDuration: '120ms',
      }}
    >
      <NavIcon name={icon} size={20} />
      {short}
    </span>
  );
}
