'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { api } from '@/lib/client';
import { dayLabel, monthLabel, todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { ageLabel, daysSince, heatOf, openSinceOf, runningBalances, stateOf } from '@/lib/people-view';
import type { PersonExpense } from '@/lib/analytics';
import { Drawer } from './drawer';
import { FlyAvatar, rectOf, type Origin } from './fly-avatar';
import { checkImageFile, PhotoCropper } from './image-upload';
import { LedgerForm, type LedgerEntry } from './ledger-form';
import { CategoryIcon, PersonMark } from './icons';
import { ListSkeleton, Modal } from './ui';
import { RoundAction } from './ledger-deck';
import { RemindSheet, type RemindTarget } from './remind-sheet';
import { useToast } from './toast';
import { CountMoney } from './motion';

/*
 * A PERSON, AS A PANEL
 * --------------------
 * Opened from a planet, a card, a chit, a face on the see-saw — anywhere a
 * person appears. From the top:
 *
 *   hero       the face, ringed in the state of the balance, and the balance
 *              itself as the number: how much, which way, how long it has been
 *              open
 *   curve      how the balance got here, entry by entry
 *   together   what you do with this person, by category
 *   statement  spending and lending as one dated story, with the running
 *              balance beside every loan
 *   dock       the things you do next, as round actions
 *
 * Coming from the orbit view the avatar flies in from its planet, and flies
 * back to wherever the planet has got to when the panel closes.
 */

type Insight = {
  person: { id: string; name: string; relationshipType: string; color: string; image?: string | null; isSelf: boolean };
  lifetimeMinor: number;
  monthMinor: number;
  month: string;
  balanceMinor: number;
  lentMinor: number;
  borrowedMinor: number;
  categories: { categoryId: string; name: string; icon: string; color: string; totalMinor: number }[];
  expenses: PersonExpense[];
  ledger: { id: string; direction: 'out' | 'in'; amountMinor: number; entryDate: string; note: string | null }[];
};

type Filter = 'all' | 'loans' | 'shared';
type Item =
  | { key: string; date: string; kind: 'ledger'; e: Insight['ledger'][number]; bal: number }
  | { key: string; date: string; kind: 'expense'; e: PersonExpense };

const PAGE = 24;

export function PersonSheet({
  id,
  origin,
  onClose,
  onOpenCategory,
}: {
  id: string;
  origin?: Origin;
  onClose: () => void;
  onOpenCategory: (id: string) => void;
}) {
  const { data, isLoading, mutate } = useSWR<Insight>(`/api/insights/person/${id}`);
  const { mutate: mutateAll } = useSWRConfig();
  const toast = useToast();
  const router = useRouter();

  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
  const [ledgerFor, setLedgerFor] = useState<null | { direction: 'out' | 'in'; settle?: number }>(null);
  const [remind, setRemind] = useState<RemindTarget | null>(null);
  const [printMenu, setPrintMenu] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  /* A phone gets a smaller face and figure, so the statement starts sooner. */
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const refresh = () => Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);

  /* ---- the avatar's journeys ---- */
  const heroAvatar = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState(!origin);
  const [flyIn, setFlyIn] = useState<{ from: Origin; to: Origin } | null>(null);
  const [flyOut, setFlyOut] = useState<{ from: Origin; to: Origin } | null>(null);
  const [exiting, setExiting] = useState(false);
  const closing = useRef(false);
  const ready = !!data;

  useEffect(() => {
    if (!origin || !ready) return;
    /* After the panel has settled, so the avatar lands where the header really is. */
    const t = setTimeout(() => {
      const r = heroAvatar.current?.getBoundingClientRect();
      if (r) setFlyIn({ from: origin, to: rectOf(r) });
      else setLanded(true);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the data first arrives
  }, [ready]);

  function requestClose() {
    if (closing.current) return;
    closing.current = true;
    const node = origin ? document.querySelector<HTMLElement>(`[data-orbit-node="${id}"]`) : null;
    const hero = heroAvatar.current?.getBoundingClientRect();
    const onScreen = hero && hero.top < window.innerHeight * 0.95;
    if (node && hero && onScreen) {
      setLanded(false);
      setFlyOut({ from: rectOf(hero), to: rectOf(node.getBoundingClientRect()) });
      setExiting(true);
      window.setTimeout(onClose, 460);
    } else {
      setExiting(true);
      window.setTimeout(onClose, 240);
    }
  }

  /* ---- what the entries say ---- */
  const person = data?.person;
  const bal = data?.balanceMinor ?? 0;
  const st = stateOf(bal);
  const tone = st === 'credit' ? 'var(--credit)' : st === 'debit' ? 'var(--rule-red)' : 'var(--text-ghost)';
  const ledger = useMemo(() => data?.ledger ?? [], [data]);
  const openSince = useMemo(() => openSinceOf(ledger), [ledger]);
  const days = daysSince(openSince);
  const heat = heatOf(days);
  const running = useMemo(() => runningBalances(ledger), [ledger]);

  const items = useMemo<Item[]>(() => {
    if (!data) return [];
    const balOf = new Map(running.map((r) => [r.id, r.balanceMinor]));
    const all: Item[] = [
      ...data.ledger.map((e) => ({ key: `l-${e.id}`, date: e.entryDate, kind: 'ledger' as const, e, bal: balOf.get(e.id) ?? 0 })),
      ...data.expenses.map((e) => ({ key: `x-${e.id}`, date: e.expenseDate, kind: 'expense' as const, e })),
    ];
    return all
      .filter((i) => (filter === 'all' ? true : filter === 'loans' ? i.kind === 'ledger' : i.kind === 'expense'))
      .sort((a, b) => (a.date === b.date ? Number(b.kind === 'ledger') - Number(a.kind === 'ledger') : a.date < b.date ? 1 : -1));
  }, [data, running, filter]);

  /* ---- actions ---- */
  async function removeLedgerEntry(entryId: string) {
    try {
      await api.del(`/api/ledger/${entryId}`);
      await refresh();
      toast('Entry deleted', 'success', {
        label: 'Undo',
        onClick: async () => {
          await api.post(`/api/ledger/${entryId}/restore`);
          await refresh();
          toast('Entry restored');
        },
      });
    } catch {
      toast('Could not delete that entry', 'error');
    }
  }

  async function clearLedger() {
    setClearing(true);
    try {
      const { ids, cleared } = await api.post<{ ids: string[]; cleared: number }>(`/api/ledger/person/${id}/clear`);
      await refresh();
      setConfirmClear(false);
      toast(`Cleared ${cleared} ${cleared === 1 ? 'entry' : 'entries'}`, 'success', {
        label: 'Undo',
        onClick: async () => {
          await api.post('/api/ledger/restore', { ids });
          await refresh();
          toast('History restored');
        },
      });
    } catch {
      toast('Could not clear the history', 'error');
    } finally {
      setClearing(false);
    }
  }

  async function printLedger() {
    if (!data || !data.ledger.length) return;
    setPrinting(true);
    try {
      const { downloadLedgerBill } = await import('./bill-pdf');
      await downloadLedgerBill({
        name: data.person.name,
        relationship: data.person.relationshipType,
        balanceMinor: data.balanceMinor,
        lentMinor: data.lentMinor,
        borrowedMinor: data.borrowedMinor,
        entries: data.ledger,
      });
    } catch (err) {
      console.error('Print bill failed', err);
      toast('Could not prepare the bill', 'error');
    } finally {
      setPrinting(false);
    }
  }

  async function printExpenses() {
    if (!data || !data.expenses.length) return;
    setPrinting(true);
    try {
      const [{ downloadExpenseBill }, { items: all }] = await Promise.all([
        import('./bill-pdf'),
        api.get<{ items: PersonExpense[] }>(`/api/insights/person/${id}/expenses`),
      ]);
      await downloadExpenseBill({
        name: data.person.name,
        relationship: data.person.relationshipType,
        lifetimeMinor: data.lifetimeMinor,
        monthMinor: data.monthMinor,
        month: data.month,
        entries: all,
      });
    } catch (err) {
      console.error('Print bill failed', err);
      toast('Could not prepare the bill', 'error');
    } finally {
      setPrinting(false);
    }
  }

  const hasLedger = (data?.ledger.length ?? 0) > 0;
  const hasExpenses = (data?.expenses.length ?? 0) > 0;
  const onPrint = () => {
    if (hasLedger && hasExpenses) setPrintMenu((v) => !v);
    else if (hasLedger) void printLedger();
    else if (hasExpenses) void printExpenses();
  };

  const [cropFile, setCropFile] = useState<File | null>(null);
  function choosePhoto(file: File | undefined) {
    if (!file) return;
    try {
      checkImageFile(file);
      setCropFile(file);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not use that photo', 'error');
    }
  }
  async function savePhoto(image: string) {
    setCropFile(null);
    try {
      await api.patch(`/api/people/${id}`, { image });
      await refresh();
      toast('Photo updated');
    } catch {
      toast('Could not save that photo', 'error');
    }
  }

  const remindTarget = (): RemindTarget | null =>
    data && bal > 0
      ? { id, name: data.person.name, color: data.person.color, image: data.person.image, amountMinor: bal, openSince }
      : null;

  /* ---- the hero ---- */
  const hero = (
    <div className="ps-hero" style={{ ['--tint' as string]: tone }}>
      <button type="button" className="ps-x" onClick={requestClose} aria-label="Close">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      {data && person ? (
        <>
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div
                ref={heroAvatar}
                className="ps-avatar"
                data-state={st}
                style={{ opacity: landed ? 1 : 0 }}
              >
                <PersonMark
                  name={person.name}
                  color={person.color}
                  size={narrow ? 64 : 76}
                  state={st === 'credit' ? 'credit' : st === 'debit' ? 'debit' : undefined}
                  image={person.image}
                />
              </div>
              <label className="ps-cam" title="Change photo" aria-label="Change photo">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 8h3l1.5-2h7L17 8h3v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z" />
                </svg>
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => {
                    choosePhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }} />
              </label>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[22px] font-bold tracking-tight leading-tight truncate">{person.name}</h2>
              <p className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                <span className="ps-pill capitalize">{person.isSelf ? 'You' : person.relationshipType}</span>
                {st !== 'settled' && days != null && (
                  <span className="ps-pill" data-heat={st === 'credit' ? heat : 'fresh'}>
                    open {ageLabel(days)}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* The number the person is about. */}
          <div className="mt-5">
            <p className="micro">{st === 'settled' ? 'Balance' : st === 'credit' ? 'They owe you' : 'You owe'}</p>
            <p className="ps-amount num font-bold tracking-tight leading-none mt-1" style={{ color: st === 'settled' ? 'var(--text)' : tone }}>
              {st === 'settled' ? 'Settled' : <CountMoney minor={Math.abs(bal)} />}
            </p>
            {st !== 'settled' && openSince && (
              <div className="mt-3">
                <div className="ps-heat" aria-hidden>
                  <span data-heat={st === 'credit' ? heat : 'fresh'} style={{ width: `${Math.max(4, Math.min(100, ((days ?? 0) / 90) * 100))}%` }} />
                </div>
                <p className="muted text-[12px] mt-1.5">
                  since {dayLabel(openSince)}
                  {(data.lentMinor > 0 || data.borrowedMinor > 0) && ` · gave ${formatINR(data.lentMinor)}, got ${formatINR(data.borrowedMinor)}`}
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="py-8">
          <ListSkeleton rows={3} />
        </div>
      )}
    </div>
  );

  /* THE DOCK */
  const dock =
    data && !data.person.isSelf ? (
      <div className="ps-dock">
            {printMenu && (
              <div className="ps-menu" role="menu">
                <button role="menuitem" onClick={() => { setPrintMenu(false); void printLedger(); }}>
                  Lending statement
                </button>
                <button role="menuitem" onClick={() => { setPrintMenu(false); void printExpenses(); }}>
                  Shared expenses
                </button>
              </div>
            )}
            <div className="flex items-start justify-between gap-1">
              {bal > 0 && (
                <RoundAction label="Remind" primary onClick={() => setRemind(remindTarget())}>
                  <Svg d="M4 6h16v10H8l-4 4z" />
                </RoundAction>
              )}
              {bal !== 0 && (
                <RoundAction label="Settle" primary={bal < 0} onClick={() => setLedgerFor({ direction: bal > 0 ? 'in' : 'out', settle: Math.abs(bal) })}>
                  <Svg d="M5 12.5l4.5 4.5L19 7.5" />
                </RoundAction>
              )}
              {(hasLedger || hasExpenses) && (
                <RoundAction label={printing ? 'Preparing' : 'Print bill'} onClick={onPrint}>
                  <Svg d="M7 8V4h10v4M7 17H5v-6h14v6h-2M8 14h8v6H8z" />
                </RoundAction>
              )}
              <RoundAction label="Lend" onClick={() => setLedgerFor({ direction: 'out' })}>
                <Svg d="M12 19V6M6 12l6-6 6 6" />
              </RoundAction>
              <RoundAction label="Expenses" onClick={() => {
                  onClose();
                  router.push(`/expenses?person=${id}`);
                }}>
                <Svg d="M5 6h14v12H5zM9 6v12M13 10h3M13 14h3" />
              </RoundAction>
            </div>
      </div>
    ) : undefined;

  return (
    <>
      <Drawer open onClose={requestClose} glass hero={hero} exiting={exiting} title={null} footer={dock}>
        {isLoading || !data ? (
          <ListSkeleton rows={6} />
        ) : (
          <div className="space-y-6 pb-2">
            {/* Spending together, in one line. */}
            <div className="grid grid-cols-2 gap-2.5">
              <Stat label="Spent together" value={formatINR(data.lifetimeMinor)} />
              <Stat label={`In ${monthLabel(data.month).split(' ')[0]}`} value={formatINR(data.monthMinor)} />
            </div>

            {/* HOW THE BALANCE GOT HERE */}
            {running.length > 0 && (
              <section>
                <p className="ps-h">How it got here</p>
                <BalanceCurve points={running} tone={tone} />
              </section>
            )}

            {/* WHAT YOU DO TOGETHER */}
            {data.categories.length > 0 && (
              <section>
                <p className="ps-h">What you do together</p>
                <div className="ps-chips scroll-x">
                  {data.categories.slice(0, 8).map((c) => (
                    <button key={c.categoryId} type="button" className="ps-chip" onClick={() => onOpenCategory(c.categoryId)}>
                      <CategoryIcon icon={c.icon} color={c.color} size={26} />
                      <span className="min-w-0 text-left">
                        <span className="block text-[12.5px] font-semibold truncate">{c.name}</span>
                        <span className="block text-[11.5px] muted num">{formatINR(c.totalMinor)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* THE STATEMENT */}
            <section>
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <p className="ps-h !mb-0">Statement</p>
                <div className="ps-seg" role="tablist" aria-label="Filter statement">
                  {(
                    [
                      ['all', 'All'],
                      ['loans', 'Loans'],
                      ['shared', 'Shared'],
                    ] as [Filter, string][]
                  ).map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={filter === k} data-on={filter === k || undefined} onClick={() => { setFilter(k); setShown(PAGE); }}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              {filter !== 'shared' && hasLedger && (
                <div className="mb-2">
                  {confirmClear ? (
                    <div className="well px-3.5 py-3">
                      <p className="text-[13px] leading-relaxed">
                        Clear all {data.ledger.length} entries with {data.person.name}? The balance goes to settled and the history disappears from the app.
                      </p>
                      <div className="flex gap-2 mt-3">
                        <button className="btn btn-ghost flex-1" onClick={() => setConfirmClear(false)} disabled={clearing}>
                          Keep them
                        </button>
                        <button className="btn btn-danger flex-1" onClick={clearLedger} disabled={clearing}>
                          {clearing ? 'Clearing…' : 'Clear history'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button className="tag" style={{ color: 'var(--rule-red)' }} onClick={() => setConfirmClear(true)}>
                      Clear all lending history
                    </button>
                  )}
                </div>
              )}

              {items.length === 0 ? (
                <p className="muted text-[13px] py-6 text-center">
                  {filter === 'loans' ? 'Nothing lent or borrowed.' : filter === 'shared' ? 'No shared expenses yet. Tag them on an expense.' : 'Nothing recorded with them yet.'}
                </p>
              ) : (
                <div>
                  {items.slice(0, shown).map((it, i, arr) => {
                    const month = it.date.slice(0, 7);
                    const head = i === 0 || arr[i - 1].date.slice(0, 7) !== month;
                    return (
                      <div key={it.key}>
                        {head && <p className="ps-month">{monthLabel(month)}</p>}
                        {it.kind === 'ledger' ? (
                          <div className="ps-row group">
                            <span className="ps-disc" data-dir={it.e.direction}>
                              {it.e.direction === 'out' ? '↑' : '↓'}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13.5px] font-medium">{it.e.direction === 'out' ? 'I lent' : 'I borrowed'}</span>
                              <span className="block text-[12px] muted truncate">
                                {dayLabel(it.e.entryDate)}
                                {it.e.note ? ` · ${it.e.note}` : ''}
                              </span>
                            </span>
                            <span className="reveal flex items-center gap-1 shrink-0">
                              <button
                                className="tag"
                                onClick={() =>
                                  setEditing({
                                    id: it.e.id,
                                    direction: it.e.direction,
                                    amount: it.e.amountMinor / 100,
                                    amountMinor: it.e.amountMinor,
                                    entryDate: it.e.entryDate,
                                    note: it.e.note,
                                    person: { id: data.person.id, name: data.person.name, avatar: '', color: data.person.color },
                                  })
                                }
                              >
                                Edit
                              </button>
                              <button className="tag" style={{ color: 'var(--rule-red)' }} onClick={() => removeLedgerEntry(it.e.id)}>
                                Delete
                              </button>
                            </span>
                            <span className="text-right shrink-0">
                              <span className="num block text-[13.5px] font-semibold" style={{ color: it.e.direction === 'out' ? 'var(--rule-red)' : 'var(--credit)' }}>
                                {it.e.direction === 'out' ? '−' : '+'}
                                {formatINR(it.e.amountMinor)}
                              </span>
                              <span className="num block text-[11px] muted">
                                {it.bal === 0 ? 'settled' : `${formatINR(Math.abs(it.bal))} ${it.bal > 0 ? 'owed' : 'owing'}`}
                              </span>
                            </span>
                          </div>
                        ) : (
                          <div className="ps-row">
                            <CategoryIcon icon={it.e.category.icon} color={it.e.category.color} size={32} />
                            <span className="min-w-0 flex-1">
                              <button className="block text-[13.5px] font-medium hover:underline text-left" onClick={() => onOpenCategory(it.e.category.id)}>
                                {it.e.category.name}
                              </button>
                              <span className="block text-[12px] muted truncate">
                                {dayLabel(it.e.expenseDate)}
                                {it.e.note ? ` · ${it.e.note}` : ''}
                              </span>
                            </span>
                            <span className="text-right shrink-0">
                              <span className="num block text-[13.5px] font-semibold">{formatINR(it.e.shareMinor)}</span>
                              {it.e.participants > 1 && (
                                <span className="num block text-[11px] muted">
                                  {formatINR(it.e.amountMinor)} ÷ {it.e.participants}
                                </span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {items.length > shown && (
                    <button className="tag mt-3" onClick={() => setShown((n) => n + PAGE)}>
                      Show {Math.min(PAGE, items.length - shown)} more
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

      </Drawer>

      {/* Modals sit above the panel. */}
      <PhotoCropper file={cropFile} shape="round" onCancel={() => setCropFile(null)} onApply={(url) => void savePhoto(url)} />

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit entry">
        {editing && (
          <LedgerForm
            key={editing.id}
            existing={editing}
            onSaved={async () => {
              setEditing(null);
              await refresh();
              toast('Entry updated');
            }}
          />
        )}
      </Modal>

      <Modal
        open={!!ledgerFor}
        onClose={() => setLedgerFor(null)}
        title={ledgerFor?.settle !== undefined ? `Settle up with ${person?.name ?? ''}` : ledgerFor?.direction === 'in' ? 'I borrowed' : 'I lent'}
      >
        {ledgerFor && (
          <LedgerForm
            key={`${ledgerFor.direction}-${ledgerFor.settle ?? ''}`}
            defaultDirection={ledgerFor.direction}
            lockedPersonId={id}
            defaultAmount={ledgerFor.settle ? ledgerFor.settle / 100 : undefined}
            intent={ledgerFor.settle !== undefined ? 'settle' : 'record'}
            onSaved={async () => {
              const settled = ledgerFor.settle !== undefined;
              setLedgerFor(null);
              await refresh();
              toast(settled ? 'Settled up' : 'Ledger updated');
            }}
          />
        )}
      </Modal>

      <RemindSheet
        target={remind}
        onClose={() => setRemind(null)}
        onSettle={(t) => {
          setRemind(null);
          setLedgerFor({ direction: 'in', settle: t.amountMinor });
        }}
      />

      {flyIn && !landed && person && (
        <FlyAvatar from={flyIn.from} to={flyIn.to} onDone={() => { setLanded(true); setFlyIn(null); }}>
          <PersonMark name={person.name} color={person.color} size={flyIn.to.w} state={st === 'credit' ? 'credit' : st === 'debit' ? 'debit' : undefined} image={person.image} />
        </FlyAvatar>
      )}
      {flyOut && person && (
        <FlyAvatar from={flyOut.from} to={flyOut.to} duration={440} onDone={() => setFlyOut(null)}>
          <PersonMark name={person.name} color={person.color} size={flyOut.to.w} state={st === 'credit' ? 'credit' : st === 'debit' ? 'debit' : undefined} image={person.image} />
        </FlyAvatar>
      )}
    </>
  );
}

function Svg({ d }: { d: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="ps-stat">
      <p className="micro">{label}</p>
      <p className="num text-[17px] font-semibold mt-0.5">{value}</p>
    </div>
  );
}

/**
 * The balance over time, drawn as the steps it actually took: it holds its
 * value between entries and jumps on the day of one. Above the dashed zero it
 * is money owed to you, below it money you owe.
 */
function BalanceCurve({ points, tone }: { points: { id: string; entryDate: string; balanceMinor: number }[]; tone: string }) {
  const W = 300;
  const H = 96;
  const first = Date.parse(points[0].entryDate);
  const end = Math.max(Date.parse(todayISO()), Date.parse(points[points.length - 1].entryDate));
  const span = Math.max(1, end - first) || 86_400_000;
  const vals = points.map((p) => p.balanceMinor);
  const hi = Math.max(0, ...vals);
  const lo = Math.min(0, ...vals);
  const pad = (hi - lo || 1) * 0.14;
  const X = (iso: string | number) => 6 + (((typeof iso === 'number' ? iso : Date.parse(iso)) - first) / span) * (W - 12);
  const Y = (v: number) => 8 + (1 - (v - (lo - pad)) / (hi + pad - (lo - pad))) * (H - 16);
  const y0 = Y(0);

  let d = `M${X(first)},${y0}`;
  let prev = 0;
  for (const p of points) {
    d += ` H${X(p.entryDate).toFixed(1)} V${Y(p.balanceMinor).toFixed(1)}`;
    prev = p.balanceMinor;
  }
  d += ` H${X(end).toFixed(1)}`;
  const area = `${d} V${y0} H${X(first)} Z`;
  const cid = useMemo(() => Math.random().toString(36).slice(2, 8), []);
  const lastLeft = `${(X(end) / W) * 100}%`;
  const lastTop = `${(Y(prev) / H) * 100}%`;

  return (
    <div>
      <div className="ps-curve" style={{ height: H }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={H} aria-hidden>
          <defs>
            <clipPath id={`${cid}-up`}>
              <rect x="0" y="0" width={W} height={y0} />
            </clipPath>
            <clipPath id={`${cid}-down`}>
              <rect x="0" y={y0} width={W} height={H - y0} />
            </clipPath>
            <linearGradient id={`${cid}-g`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--credit)" stopOpacity="0.5" />
              <stop offset="1" stopColor="var(--credit)" stopOpacity="0.04" />
            </linearGradient>
            <linearGradient id={`${cid}-r`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor="var(--rule-red)" stopOpacity="0.5" />
              <stop offset="1" stopColor="var(--rule-red)" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${cid}-g)`} clipPath={`url(#${cid}-up)`} />
          <path d={area} fill={`url(#${cid}-r)`} clipPath={`url(#${cid}-down)`} />
          <line x1="0" x2={W} y1={y0} y2={y0} stroke="var(--border-strong)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          <path d={d} fill="none" stroke={tone} strokeWidth="1.8" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="ps-dot" style={{ left: lastLeft, top: lastTop, background: tone }} aria-hidden />
      </div>
      <div className="flex justify-between text-[11px] muted mt-1.5">
        <span>{dayLabel(points[0].entryDate)}</span>
        <span>today</span>
      </div>
    </div>
  );
}
