'use client';

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { api, qs } from '@/lib/client';
import { currentMonth, dayLabel, fullDayLabel, monthLabel, monthRange, shiftMonth, todayISO, weekRange } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { Category, Person } from '@/lib/types';
import type { FeedTotals, Transaction, TxKind } from '@/lib/transactions';
import { clusterTransactions, type TxCluster } from '@/lib/cluster';
import {
  Card,
  EmptyState,
  ErrorState,
  ListSkeleton,
  Modal,
  Money,
} from '@/components/ui';
import { useShell } from '@/components/app-shell';
import { CategoryIcon, NavIcon, PersonMark } from '@/components/icons';
import { LedgerForm, type LedgerEntry } from '@/components/ledger-form';
import { useFreshKeys, useReducedMotion } from '@/components/motion';
import {
  CardStat,
  DebitCard,
  LedgerRow,
  PullCard,
  RoundAction,
} from '@/components/ledger-deck';

const KINDS: { key: TxKind; label: string; color: string; path: string }[] = [
  // Icon-only pills: the arrow says which way the money moved, the colour says what it means.
  { key: 'expense', label: 'Spent', color: 'var(--text)', path: 'M7 17 17 7M9 7h8v8' },
  { key: 'lent', label: 'Lent', color: 'var(--danger)', path: 'M12 19V5M6 11l6-6 6 6' },
  { key: 'borrowed', label: 'Borrowed', color: 'var(--success)', path: 'M12 5v14M6 13l6 6 6-6' },
];

function KindIcon({ path }: { path: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      }
    >
      <Transactions />
    </Suspense>
  );
}

/**
 * The ledger. One row per transaction, grouped by day, with the day's own
 * subtotal in a heading that stays put while its rows scroll under it — the
 * thing a paper ledger does for free and most apps drop.
 */
function Transactions() {
  const params = useSearchParams();
  const router = useRouter();
  const { openAdd, toast } = useShell();
  const { mutate } = useSWRConfig();

  /*
   * A day or a week inside the month, from ?day= or ?week= — where the
   * dashboard's Today and This week figures, and a day's bar on This month,
   * land. The week is the same Monday-start week those figures add up, so the
   * list shows exactly the money the figure counted. Changing month drops it.
   */
  const [range, setRange] = useState<{ start: string; end: string; label: string } | null>(() => {
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const day = params.get('day');
    if (day && iso.test(day)) return { start: day, end: day, label: fullDayLabel(day) };
    const week = params.get('week');
    if (week && iso.test(week)) {
      const w = weekRange(week);
      return { ...w, label: `Week of ${dayLabel(w.start)}` };
    }
    return null;
  });
  const [month, setMonthState] = useState(range ? range.start.slice(0, 7) : currentMonth());
  const setMonth = (m: string) => {
    setMonthState(m);
    setRange(null);
    setExpanded(false);
  };
  // Collapsed, the ledger is a preview: three entries on a phone, three days on a desktop.
  const [expanded, setExpanded] = useState(false);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [personIds, setPersonIds] = useState<string[]>(params.get('person') ? [params.get('person')!] : []);
  const [kinds, setKinds] = useState<TxKind[]>([]);
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [limit, setLimit] = useState(150);
  const [openCluster, setOpenCluster] = useState<{ cluster: TxCluster; date: string } | null>(null);
  const [editingLedger, setEditingLedger] = useState<string | null>(null);

  const { start, end } = range ?? monthRange(month);
  const cats = useSWR<{ items: Category[] }>('/api/categories');
  const people = useSWR<{ items: Person[] }>('/api/people');
  const me = useSWR<{ user: { name: string } }>('/api/auth/me');
  const userName = me.data?.user.name ?? 'Money Flow';

  const key = `/api/transactions${qs({ start, end, categoryIds, personIds, kinds, search: search.trim(), limit })}`;
  const { data, error, isLoading, isValidating } = useSWR<{
    items: Transaction[];
    hasMore: boolean;
    totals: FeedTotals;
  }>(key);

  /*
   * Grouped by day, then folded within the day: three identical cigarette runs
   * become one ₹45 row with the entries a tap away. Clustering is display only
   * — the day's subtotal below still adds the individual amounts.
   */
  const groups = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const t of data?.items ?? []) {
      const list = map.get(t.date) ?? [];
      list.push(t);
      map.set(t.date, list);
    }
    return [...map.entries()].map(([date, items]) => ({
      date,
      items,
      clusters: clusterTransactions(items),
    }));
  }, [data]);

  /*
   * Four figures that never mix. Spending, lending, borrowing — and investing,
   * which looks like an expense in this list because it is one row in the same
   * table, but is not money spent. See the note at the top of analytics.ts.
   *
   * These come from the server, aggregated over the WHOLE filter. They used to
   * be summed from `data.items`, which is capped at 150 rows — so a month with
   * 200 transactions showed a total missing fifty of them that quietly
   * corrected itself when you pressed Load more.
   */
  const totals: FeedTotals = data?.totals ?? {
    spentMinor: 0,
    investedMinor: 0,
    incomeMinor: 0,
    lentMinor: 0,
    borrowedMinor: 0,
    count: 0,
    spentCount: 0,
    lentCount: 0,
    borrowedCount: 0,
    lentPeople: 0,
    borrowedPeople: 0,
  };

  /* Over the days of the month that have happened, not the days that had
     spending — the same denominator rule the weekday chart follows. */
  const dailyAverageMinor = useMemo(() => {
    /* Narrowed to a day or a week, the average is over the days shown. */
    if (range) {
      const last = range.end < todayISO() ? range.end : todayISO();
      const days = Math.max(1, Math.round((Date.parse(last) - Date.parse(range.start)) / 86_400_000) + 1);
      return Math.round(totals.spentMinor / days);
    }
    const isCurrent = month === todayISO().slice(0, 7);
    const days = isCurrent
      ? Number(todayISO().slice(8, 10))
      : Number(monthRange(month).end.slice(8, 10));
    return days > 0 ? Math.round(totals.spentMinor / days) : 0;
  }, [totals.spentMinor, month, range]);

  /*
   * Rows that were not here a moment ago, or changed — the one you just added
   * or edited — wash once, so the eye finds it. Only within one view: a new
   * month or filter replaces every row, and none of that is news. The
   * baseline is taken only once a load has finished, against the query it
   * belongs to.
   */
  const sigOf = (c: TxCluster) =>
    `${c.key}|${c.totalMinor}|${c.lead.date}|${c.lead.note ?? ''}|${c.lead.category?.id ?? ''}|${c.lead.people
      .map((p) => p.id)
      .join(',')}`;
  const fresh = useFreshKeys(
    groups.flatMap((g) => g.clusters.map(sigOf)),
    !!data && !isValidating,
    key,
  );

  function toggleKind(k: TxKind) {
    setKinds((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
  }

  const activeFilters = categoryIds.length + personIds.length + kinds.length + (search ? 1 : 0);
  const today = todayISO();

  function clearFilters() {
    setCategoryIds([]);
    setPersonIds([]);
    setKinds([]);
    setSearch('');
  }

  async function refreshAll() {
    await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
  }

  const atCurrent = month >= currentMonth();
  const openSearch = () =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
  async function pullRefresh() {
    await refreshAll();
    toast('Up to date');
  }
  let rowIndex = 0;
  const collapsed = !expanded && !range && activeFilters === 0;
  const totalClusters = groups.reduce((n, g) => n + g.clusters.length, 0);
  const canExpand = collapsed && totalClusters > 3;

  const dayLabelFor = (d: string) => (d === today ? 'Today' : fullDayLabel(d));

  const card = (
    <PullCard
      canNext={!atCurrent}
      onPrev={() => setMonth(shiftMonth(month, -1))}
      onNext={() => setMonth(shiftMonth(month, 1))}
      onRefresh={pullRefresh}
      refreshing={isValidating}
    >
      <DebitCard
        name={userName}
        caption={range ? `Spent · ${range.label}` : 'Spent'}
        spentMinor={totals.spentMinor}
        onAmountClick={() => toggleKind('expense')}
        detail={
          <>
            {totals.spentCount} {totals.spentCount === 1 ? 'entry' : 'entries'}
            {dailyAverageMinor > 0 && (
              <>
                {' '}· <span className="num">{formatINR(dailyAverageMinor)}</span>/day
              </>
            )}
          </>
        }
        stepper={
          <span className="flex items-center gap-1">
            <button type="button" className="deck-nav" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              ‹
            </button>
            <span className="num text-[12.5px] font-semibold min-w-[5.4rem] text-center" style={{ color: 'rgba(230,232,234,0.85)' }}>
              <span key={month} className="month-fwd inline-block">{monthLabel(month)}</span>
            </span>
            <button type="button" className="deck-nav" aria-label="Next month" disabled={atCurrent} onClick={() => setMonth(shiftMonth(month, 1))}>
              ›
            </button>
          </span>
        }
      />
    </PullCard>
  );

  /*
   * NOTHING RECORDED. With no entries and no filter to blame, the page stops
   * being a list with nothing in it and becomes an invitation: the card
   * centred and gently floating, a sample of what an entry looks like, and one
   * big button that pulses. The month arrows stay on the card, so a past
   * month with nothing in it can still be stepped away from.
   */
  /*
   * Which layout the page is wearing. It only changes once a load has
   * settled: stepping from one empty month to another passes through a
   * loading moment, and flipping layouts for it would send the card flying
   * out and straight back.
   */
  const settled = !isLoading && !error;
  const wantsEmpty = settled && groups.length === 0 && activeFilters === 0 && !range;
  const [isEmpty, setIsEmpty] = useState(false);
  useEffect(() => {
    if (settled) setIsEmpty(wantsEmpty);
  }, [settled, wantsEmpty]);

  /*
   * THE CARD TRAVELS. The card is the same element in both layouts — centred
   * when there is nothing to list, pinned left beside the list when there is.
   * When the layout changes it is measured before and after, and played from
   * where it was to where it is (a FLIP), on a spring. The rows then arrive
   * behind it in sequence.
   */
  const reduced = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const lastRect = useRef<DOMRect | null>(null);
  const lastEmpty = useRef(isEmpty);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const next = el.getBoundingClientRect();
    const prev = lastRect.current;
    if (prev && lastEmpty.current !== isEmpty && !reduced && next.width > 0) {
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      const sx = prev.width / next.width;
      el.animate(
        [
          { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx})` },
          { transformOrigin: 'top left', transform: 'none' },
        ],
        { duration: 820, easing: 'cubic-bezier(0.34, 1.2, 0.64, 1)' },
      );
    }
    lastEmpty.current = isEmpty;
    lastRect.current = el.getBoundingClientRect();
  });

  /* What replaces the list when there is nothing to list. */
  const current = month === currentMonth();
  const samples = [
    { title: 'Coffee with friends', sub: 'Outside Food', amount: '−₹120', glyph: 'M5 9h11v5a4 4 0 01-4 4H9a4 4 0 01-4-4zM16 10h1.5a2 2 0 010 4H16M8 4v2M12 4v2' },
    { title: 'Auto to college', sub: 'Transport', amount: '−₹85', glyph: 'M5 16V9l2-4h10l2 4v7M5 13h14M8 18v1.5M16 18v1.5' },
    { title: 'Pocket money', sub: 'Income', amount: '+₹2,000', glyph: 'M12 5v14M7 14l5 5 5-5', income: true },
  ];
  const ghostPanel = (
    <div className="ledger-panel" style={{ borderStyle: 'dashed' }} aria-hidden>
      <p className="micro px-5 pt-4 pb-1">What an entry looks like</p>
      {samples.map((r, i) => (
        <div key={r.title} style={{ opacity: 0.85 - i * 0.22 }}>
          <div className="lrow-hit row-in ghost-row" style={{ ['--i' as string]: i + 2, cursor: 'default' }}>
            <span className="lrow-disc lrow-disc-sm" data-tone={r.income ? 'in' : undefined}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={r.glyph} />
              </svg>
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block text-[14px] font-semibold truncate">{r.title}</span>
              <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>{r.sub}</span>
            </span>
            <span className="num text-[14px] font-semibold" style={r.income ? { color: 'var(--credit)' } : undefined}>
              {r.amount}
            </span>
          </div>
        </div>
      ))}
    </div>
  );

  const emptyContent = (
    <>
    <div className="text-center empty-rise" style={{ ['--i' as string]: 1 }}>
      <h2 className="text-[26px] font-bold tracking-tight leading-tight">
        {current ? 'Make your first entry' : `Nothing in ${monthLabel(month)}`}
      </h2>
      <p className="muted text-[14px] mt-2 leading-relaxed">
        {current
          ? 'Log a chai, a cab or a shared dinner. It takes ten seconds, and the card above starts counting.'
          : 'Nothing was recorded this month. Add one, or step back to a month that has some.'}
      </p>
    </div>

    <div className="lg:hidden">{ghostPanel}</div>

    <div className="empty-rise" style={{ ['--i' as string]: 4 }}>
      <button type="button" className="btn btn-primary cta-first w-full" style={{ height: '3.5rem', fontSize: '1rem' }} onClick={() => openAdd()}>
        <NavIcon name="plus" size={20} />
        Add transaction
      </button>
      <p className="muted text-[12px] text-center mt-3 max-lg:hidden">
        or press <kbd className="px-1.5 py-0.5 rounded font-semibold" style={{ background: 'var(--surface-2)' }}>N</kbd> anywhere
      </p>
    </div>
    </>
  );

  /* Left of the centred card, from a laptop up: how the first minute goes. */
  const steps = [
    { n: 1, title: 'Tap Add', text: 'Press the button below, or hit N anywhere in the app.' },
    { n: 2, title: 'Fill three things', text: 'An amount, a category, and who it was with. A note is optional.' },
    { n: 3, title: 'Watch the card count', text: 'Your month starts to take shape the moment you save.' },
  ];
  const emptyLeft = (
    <div className="hidden lg:block empty-rise" style={{ ['--i' as string]: 1 }}>
      <p className="micro mb-4">The first minute</p>
      <ol className="relative space-y-6">
        <span className="absolute left-[15px] top-4 bottom-4 w-px" style={{ background: 'var(--border-strong)' }} aria-hidden />
        {steps.map((st) => (
          <li key={st.n} className="relative flex gap-4">
            <span
              className="num w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0 z-[1]"
              style={{ background: st.n === 1 ? 'var(--brass)' : 'var(--surface-2)', color: st.n === 1 ? 'var(--on-brass)' : 'var(--text-muted)', border: '1px solid var(--border-strong)' }}
            >
              {st.n}
            </span>
            <span>
              <span className="block text-[15px] font-semibold">{st.title}</span>
              <span className="block text-[13px] leading-relaxed mt-0.5" style={{ color: 'var(--text-muted)' }}>{st.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <Link href="/settings/import" className="inline-flex items-center gap-2 mt-8 text-[13px] font-semibold" style={{ color: 'var(--accent)' }}>
        Already keep a spreadsheet? Import it →
      </Link>
    </div>
  );
  const emptyRight = (
    <div className="hidden lg:block space-y-4 empty-rise" style={{ ['--i' as string]: 2 }}>
      {ghostPanel}
      <p className="muted text-[12.5px] leading-relaxed px-1">
        Lent someone money or borrowed some? Log it under <strong style={{ color: 'var(--text)' }}>Lent</strong> or{' '}
        <strong style={{ color: 'var(--text)' }}>Borrowed</strong> and the balance with that person stays straight.
      </p>
    </div>
  );

  return (
    <div
      className={
        isEmpty
          ? 'mx-auto w-full max-w-[26rem] lg:max-w-[74rem] min-h-[calc(100dvh-14rem)] grid content-center gap-7 lg:grid-cols-[minmax(0,1fr)_26rem_minmax(0,1fr)] lg:gap-14 lg:items-center py-2'
          : 'grid gap-6 lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)] lg:items-start xl:gap-10'
      }
    >
      {/*
        LEFT (top on a phone): the month card and what you can do with it.
        On a laptop this column stays put while the list scrolls past, so the
        figures you are reading the list against never leave the screen.
      */}
      {isEmpty && emptyLeft}

      <aside className={isEmpty ? 'flex flex-col gap-7' : 'space-y-6 lg:sticky lg:top-24'}>
        {!isEmpty && (
        <div className="hidden lg:block">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="w-2 h-2 rounded-full pulse-dot" style={{ background: 'var(--accent)' }} aria-hidden />
            <span className="micro">Master ledger</span>
          </div>
          <h1 className="text-[28px] font-bold tracking-tight leading-tight">Ledger</h1>
        </div>
        )}
        <h1 className="sr-only">Ledger, {monthLabel(month)}</h1>

        <div ref={cardRef}>
          <div className={isEmpty ? 'empty-float' : undefined}>{card}</div>
        </div>

        {isEmpty ? (
          emptyContent
        ) : (
          <>

        <div className="grid grid-cols-3 gap-2 empty-rise" style={{ ['--i' as string]: 0 }}>
          <CardStat
            label={totals.incomeMinor > 0 || totals.investedMinor === 0 ? 'Income' : 'Invested'}
            minor={totals.incomeMinor > 0 || totals.investedMinor === 0 ? totals.incomeMinor : totals.investedMinor}
            tone="var(--hi)"
            href={totals.incomeMinor > 0 || totals.investedMinor === 0 ? '/income' : '/goals'}
          />
          <CardStat label="Lent" minor={totals.lentMinor} tone="var(--rule-red)" active={kinds.includes('lent')} onClick={() => toggleKind('lent')} />
          <CardStat label="Borrowed" minor={totals.borrowedMinor} tone="var(--credit)" active={kinds.includes('borrowed')} onClick={() => toggleKind('borrowed')} />
        </div>

        <div className="flex items-start justify-between gap-2 px-1 empty-rise" style={{ ['--i' as string]: 1 }}>
          <RoundAction label="Add" primary onClick={() => openAdd()}>
            <NavIcon name="plus" size={22} />
          </RoundAction>
          <RoundAction label="Filters" badge={activeFilters} onClick={() => setFiltersOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
              <path d="M4 7h16M7 12h10M10 17h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </RoundAction>
          <RoundAction label="Search" onClick={openSearch}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
              <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </RoundAction>
          <RoundAction label="Insights" onClick={() => router.push('/analytics/month')}>
            <NavIcon name="analytics" size={20} />
          </RoundAction>
        </div>
          </>
        )}
      </aside>

      {isEmpty ? (
        emptyRight
      ) : (
      <section className="min-w-0 space-y-4">
        {(range || activeFilters > 0) && (
        <div className="scroll-x flex items-center gap-2 -mx-1 px-1 pb-1">
          {range && (
            <button
              className="chip shrink-0"
              data-selected
              onClick={() => setRange(null)}
              aria-label={`Show all of ${monthLabel(month)}, not only ${range.label}`}
            >
              {range.label} ×
            </button>
          )}
          {activeFilters > 0 && (
            <button className="tag shrink-0 ml-auto" onClick={clearFilters}>
              Clear all ×
            </button>
          )}
        </div>
        )}

        {error ? (
          <ErrorState message={error.message} />
        ) : isLoading ? (
          <div className="ledger-panel">
            <ListSkeleton rows={8} />
          </div>
        ) : groups.length === 0 ? (
          <div className="ledger-panel">
            <EmptyState
              title="Nothing here"
              hint={
                activeFilters
                  ? 'No transactions match these filters.'
                  : `Nothing recorded for ${monthLabel(month)} yet.`
              }
              action={
                activeFilters ? (
                  <button className="btn btn-ghost" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => openAdd()}>
                    Add transaction
                  </button>
                )
              }
            />
          </div>
        ) : (
          /* `overflow: clip` on the panel, never `hidden` — see the note on
             .ledger-panel: hidden makes it a scroll container and the sticky
             day headings would pin inside it. */
          <div className="ledger-panel">
            <div className="flex items-baseline justify-between px-5 pt-5 pb-2">
              <h2 className="text-[17px] font-semibold">Transactions</h2>
              <span className="micro">
                {totals.spentCount + totals.lentCount + totals.borrowedCount} this {range ? 'range' : 'month'}
              </span>
            </div>
            {groups.map(({ date, items, clusters }, gi) => {
              const groupCls = collapsed ? [rowIndex >= 9 ? 'lg:hidden' : '', rowIndex >= 3 ? 'max-lg:hidden' : ''].filter(Boolean).join(' ') : '';
              return (
                <div key={date} className={groupCls || undefined}>
                  {clusters.map((c) => (
                    <div
                      key={c.key}
                      className={[fresh.has(sigOf(c)) ? 'wash' : '', collapsed && rowIndex >= 3 ? 'max-lg:hidden' : '', collapsed && rowIndex >= 9 ? 'lg:hidden' : ''].filter(Boolean).join(' ') || undefined}
                    >
                      <LedgerRow
                        tx={c.lead}
                        amountMinor={c.totalMinor}
                        count={c.items.length}
                        index={rowIndex++}
                        dayText={dayLabelFor(date)}
                        onOpen={() => setOpenCluster({ cluster: c, date })}
                        onEdit={
                          c.items.length === 1 && c.lead.kind !== 'expense'
                            ? () => setEditingLedger(c.lead.id)
                            : undefined
                        }
                      />
                    </div>
                  ))}
                </div>
              );
            })}

            {canExpand && (
              <button type="button" className={`see-all w-full ${totalClusters <= 9 ? 'lg:hidden' : ''}`} onClick={() => setExpanded(true)}>
                See all
              </button>
            )}

            {!collapsed && data?.hasMore && (
              <button
                className="w-full py-3.5 text-[13px] font-semibold border-t"
                style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}
                onClick={() => setLimit((l) => l + 150)}
              >
                Load more
              </button>
            )}
          </div>
        )}
      </section>
      )}

      <EditLedgerModal id={editingLedger} onClose={() => setEditingLedger(null)} onSaved={refreshAll} />

      <ClusterModal
        open={openCluster}
        onClose={() => setOpenCluster(null)}
        onEditLedger={(id) => {
          setOpenCluster(null);
          setEditingLedger(id);
        }}
      />

      <Modal open={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filters" wide>
        <div className="space-y-5">
          <div>
            <label className="label" htmlFor="tx-search">
              Search notes
            </label>
            <input
              id="tx-search"
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="dinner, cab…"
            />
          </div>

          <div>
            <span className="label">Type</span>
            <div className="flex flex-wrap gap-2">
              <button className="chip" data-selected={kinds.length === 0} onClick={() => setKinds([])}>
                <KindIcon path="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
                Everything
                <span className="micro ml-1" style={{ color: 'inherit', opacity: 0.6 }}>
                  {totals.spentCount + totals.lentCount + totals.borrowedCount}
                </span>
              </button>
              {KINDS.map((k) => (
                <button key={k.key} className="chip" data-selected={kinds.includes(k.key)} onClick={() => toggleKind(k.key)}>
                  <span style={{ color: kinds.includes(k.key) ? 'inherit' : k.color, display: 'inline-flex' }}>
                    <KindIcon path={k.path} />
                  </span>
                  {k.label}
                  <span className="micro ml-1" style={{ color: 'inherit', opacity: 0.6 }}>
                    {k.key === 'expense' ? totals.spentCount : k.key === 'lent' ? totals.lentCount : totals.borrowedCount}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="label">Categories</span>
            <div className="flex flex-wrap gap-2">
              {cats.data?.items.map((c) => (
                <button
                  key={c.id}
                  className="chip"
                  data-selected={categoryIds.includes(c.id)}
                  onClick={() => setCategoryIds((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))}
                >
                  <CategoryIcon icon={c.icon} color={c.color} size={18} />
                  {c.name}
                </button>
              ))}
            </div>
            {categoryIds.length > 0 && kinds.some((k) => k !== 'expense') && (
              <p className="muted text-xs mt-2">Lent and borrowed entries have no category, so they are hidden.</p>
            )}
          </div>

          <div>
            <span className="label">People</span>
            <div className="flex flex-wrap gap-2">
              {people.data?.items.map((p) => (
                <button
                  key={p.id}
                  className="chip"
                  data-selected={personIds.includes(p.id)}
                  onClick={() => setPersonIds((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))}
                >
                  <PersonMark name={p.name} color={p.color} size={18} />
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="sheet-actions justify-end">
            <button className="btn btn-ghost" onClick={clearFilters}>
              Clear
            </button>
            <button className="btn btn-primary" onClick={() => setFiltersOpen(false)}>
              Show results
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/**
 * The entries behind a clustered row. Nothing here is new information — it is
 * the same rows the ledger would have printed, which is the point: folding them
 * up must never make one unreachable.
 */
function ClusterModal({
  open,
  onClose,
  onEditLedger,
}: {
  open: { cluster: TxCluster; date: string } | null;
  onClose: () => void;
  onEditLedger: (id: string) => void;
}) {
  const { openAdd } = useShell();
  const lead = open?.cluster.lead;
  const title = lead
    ? lead.note || lead.category?.name || (lead.kind === 'lent' ? 'Money given' : 'Money received')
    : '';

  return (
    <Modal open={!!open} onClose={onClose} title={title}>
      {open && lead && (
        <>
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <Money minor={open.cluster.totalMinor} className="text-3xl font-semibold" />
            <span className="micro">{dayLabel(open.date)}</span>
          </div>
          <p className="muted text-[13px] mb-5">
            {open.cluster.items.length} entries
            {lead.category ? ` · ${lead.category.name}` : ''}
            {lead.people.length ? ` · ${lead.people.map((p) => p.name).join(', ')}` : ''}
          </p>

          <p className="muted text-xs mb-2">Tap an entry to edit or delete it.</p>
          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {open.cluster.items.map((t) => (
              <li key={`${t.kind}-${t.id}`}>
                <button
                  type="button"
                  className="w-full flex items-center gap-3 py-3 text-left"
                  onClick={async () => {
                    if (t.kind === 'expense') {
                      const full = await api.get<never>(`/api/expenses/${t.id}`);
                      onClose();
                      openAdd(full);
                    } else {
                      onEditLedger(t.id);
                    }
                  }}
                >
                  <Money minor={t.amountMinor} className="text-[14px] font-semibold flex-1" />
                  <span aria-hidden style={{ color: 'var(--text-muted)' }}>›</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

/**
 * Editing one lent/borrowed entry.
 *
 * Fetched by id rather than passed down: the row in the feed is a `Transaction`
 * — the merged shape — and `LedgerForm` wants the ledger entry itself, with its
 * person and its major-unit amount. Asking the API is cheaper than widening the
 * feed for one sheet.
 */
function EditLedgerModal({
  id,
  onClose,
  onSaved,
}: {
  id: string | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useShell();
  const { data } = useSWR<LedgerEntry>(id ? `/api/ledger/${id}` : null);

  return (
    <Modal open={!!id} onClose={onClose} title="Edit entry">
      {data ? (
        <LedgerForm
          key={data.id}
          existing={data}
          onSaved={async () => {
            onClose();
            await onSaved();
            toast('Entry updated');
          }}
          onDeleted={onClose}
        />
      ) : (
        <ListSkeleton rows={4} />
      )}
    </Modal>
  );
}
