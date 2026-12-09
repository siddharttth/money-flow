'use client';

import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import Link from 'next/link';
import { api } from '@/lib/client';
import { formatINR } from '@/lib/money';
import { dayLabel, monthLabel } from '@/lib/dates';
import type { Transaction } from '@/lib/transactions';
import type { PersonExpense } from '@/lib/analytics';
import type { Expense } from '@/lib/types';
import { Drawer } from './drawer';
import { ListSkeleton, EmptyState, Modal, Money } from './ui';
import { LedgerForm, type LedgerEntry } from './ledger-form';
import { ShareBar } from './graph';
import { useShell } from './app-shell';
import { CategoryIcon, PersonMark } from './icons';
import { useToast } from './toast';
import { InlineEdit } from './motion';
import { useSaveCategory } from './plan-cards';

/**
 * The app's connective tissue: a person or category name is clickable
 * everywhere, and opens the same inspector regardless of which screen you
 * were on. One provider owns the open entity so no screen has to wire it up.
 */

/**
 * A category drawer answers a different question depending on where it was
 * opened from. On a month-scoped screen it is "what did this cost in
 * September, and can I fix a row"; on the Lifetime page it is "what has this
 * cost me, month after month". Listing September's transactions on a page
 * whose whole premise is that nothing is month-scoped was the wrong answer,
 * and on a quiet category an empty one.
 */
export type CategoryScope = 'month' | 'lifetime';

type Entity =
  | { type: 'person'; id: string }
  | { type: 'category'; id: string; scope: CategoryScope }
  | null;

const Ctx = createContext<{
  openPerson: (id: string) => void;
  openCategory: (id: string, scope?: CategoryScope) => void;
  close: () => void;
}>({ openPerson: () => {}, openCategory: () => {}, close: () => {} });

export const useInspector = () => useContext(Ctx);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [entity, setEntity] = useState<Entity>(null);

  const openPerson = useCallback((id: string) => setEntity({ type: 'person', id }), []);
  const openCategory = useCallback(
    (id: string, scope: CategoryScope = 'month') => setEntity({ type: 'category', id, scope }),
    [],
  );
  const close = useCallback(() => setEntity(null), []);

  return (
    <Ctx.Provider value={{ openPerson, openCategory, close }}>
      {children}
      {entity?.type === 'person' && <PersonInspector id={entity.id} onClose={close} />}
      {entity?.type === 'category' && (
        <CategoryInspector id={entity.id} scope={entity.scope} onClose={close} />
      )}
    </Ctx.Provider>
  );
}

/* ------------------------------- shared bits ------------------------------ */

function Kpi({ label, children, tone }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg px-3 py-2.5" style={{ background: 'var(--surface-2)' }}>
      <p className="micro mb-1">{label}</p>
      <p className="text-lg font-semibold num" style={{ color: tone }}>
        {children}
      </p>
    </div>
  );
}

function Tabs({ tabs, active, onChange }: { tabs: string[]; active: string; onChange: (t: string) => void }) {
  return (
    <div className="flex gap-1 p-1 rounded-lg mb-4" style={{ background: 'var(--surface-2)' }}>
      {tabs.map((t) => (
        <button
          key={t}
          onClick={() => onChange(t)}
          className="flex-1 h-9 rounded-md text-xs font-semibold transition-colors"
          style={{
            transitionDuration: '150ms',
            background: active === t ? 'var(--surface)' : 'transparent',
            color: active === t ? 'var(--text)' : 'var(--text-muted)',
          }}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

/**
 * One expense as it lands on one person: their share, with the whole bill and
 * the number of ways it went shown beside it.
 *
 * Printing "₹25" alone would be a figure with no provenance — the row it came
 * from says ₹75 everywhere else in the app. "₹75 ÷ 3" is the working, so the
 * two numbers can be reconciled at a glance instead of looking like a bug.
 */
function ShareRow({
  entry,
  onCategory,
}: {
  entry: PersonExpense;
  onCategory?: (id: string) => void;
}) {
  const split = entry.participants > 1;
  return (
    <div className="flex items-center gap-3 py-2.5">
      <CategoryIcon icon={entry.category.icon} color={entry.category.color} size={32} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">
          {onCategory ? (
            <button className="hover:underline py-1.5 -my-1.5" onClick={() => onCategory(entry.category.id)}>
              {entry.category.name}
            </button>
          ) : (
            entry.category.name
          )}
        </p>
        <p className="muted text-xs truncate">
          {dayLabel(entry.expenseDate)}
          {entry.note ? ` · ${entry.note}` : ''}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <Money minor={entry.shareMinor} className="text-sm font-semibold" />
        {split && (
          <p className="num text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {formatINR(entry.amountMinor)} ÷ {entry.participants}
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ person drawer ----------------------------- */

type PersonInsight = {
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

function PersonInspector({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, isLoading, mutate } = useSWR<PersonInsight>(`/api/insights/person/${id}`);
  /* A lent/borrowed entry recorded wrong was previously unfixable from here —
     the list was read-only, and `LedgerForm` has supported editing all along. */
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
  const [tab, setTab] = useState('Expenses');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const { openCategory } = useInspector();
  const toast = useToast();
  const { mutate: mutateAll } = useSWRConfig();

  /**
   * Soft-deletes every entry with this person and offers the way back.
   *
   * The undo is not decoration: this is one tap that erases years of history,
   * and the rows are only marked deleted, so restoring them is exact rather
   * than a re-entry job.
   */
  /** One entry, soft-deleted, with the same undo the ledger page offers. */
  async function removeLedgerEntry(entryId: string) {
    try {
      await api.del(`/api/ledger/${entryId}`);
      await Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);
      toast('Entry deleted', 'success', {
        label: 'Undo',
        onClick: async () => {
          await api.post(`/api/ledger/${entryId}/restore`);
          await Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);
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
      const { ids, cleared } = await api.post<{ ids: string[]; cleared: number }>(
        `/api/ledger/person/${id}/clear`,
      );
      await Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);
      setConfirmClear(false);
      toast(`Cleared ${cleared} ${cleared === 1 ? 'entry' : 'entries'}`, 'success', {
        label: 'Undo',
        onClick: async () => {
          await api.post('/api/ledger/restore', { ids });
          await Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);
          toast('History restored');
        },
      });
    } catch {
      toast('Could not clear the history', 'error');
    } finally {
      setClearing(false);
    }
  }

  /** Renders this person's lending ledger to a PDF from what is already on screen. */
  async function printBill() {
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

  /**
   * The same, for the Expenses tab. The rows are fetched whole on the click:
   * the drawer's list stops at 60, and a statement has to reach the lifetime
   * total printed above it.
   */
  async function printExpenseBill() {
    if (!data || !data.expenses.length) return;
    setPrinting(true);
    try {
      const [{ downloadExpenseBill }, { items }] = await Promise.all([
        import('./bill-pdf'),
        api.get<{ items: PersonExpense[] }>(`/api/insights/person/${id}/expenses`),
      ]);
      await downloadExpenseBill({
        name: data.person.name,
        relationship: data.person.relationshipType,
        lifetimeMinor: data.lifetimeMinor,
        monthMinor: data.monthMinor,
        month: data.month,
        entries: items,
      });
    } catch (err) {
      console.error('Print bill failed', err);
      toast('Could not prepare the bill', 'error');
    } finally {
      setPrinting(false);
    }
  }

  const bal = data?.balanceMinor ?? 0;

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        data ? (
          <div className="flex items-center gap-3 min-w-0">
            <PersonMark name={data.person.name} color={data.person.color} size={40} image={data.person.image} />
            <div className="min-w-0">
              <h2 className="text-base font-semibold truncate">{data.person.name}</h2>
              <span className="micro capitalize">{data.person.relationshipType}</span>
            </div>
          </div>
        ) : (
          <h2 className="text-base font-semibold">Loading…</h2>
        )
      }
      footer={
        data && !data.person.isSelf ? (
          <div className="flex gap-2">
            <Link href={`/people?settle=${id}`} onClick={onClose} className="btn btn-ghost flex-1 text-sm">
              Settle up
            </Link>
            <Link href={`/expenses?person=${id}`} onClick={onClose} className="btn btn-primary flex-1 text-sm">
              Log expense
            </Link>
          </div>
        ) : undefined
      }
    >
      {isLoading || !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            <Kpi label="Spent · lifetime">{formatINR(data.lifetimeMinor)}</Kpi>
            <Kpi label={`Spent · ${monthLabel(data.month).split(' ')[0]}`}>{formatINR(data.monthMinor)}</Kpi>
          </div>

          <div
            className="rounded-lg px-3 py-3 mb-5 border"
            style={{
              background: bal === 0 ? 'var(--surface-2)' : bal > 0 ? 'var(--credit-soft)' : 'var(--rule-red-soft)',
              borderColor: 'var(--border)',
            }}
          >
            <p className="micro mb-1">Net ledger balance</p>
            <p
              className="text-xl font-semibold num"
              style={{ color: bal === 0 ? 'var(--text)' : bal > 0 ? 'var(--credit)' : 'var(--rule-red)' }}
            >
              {bal === 0 ? 'Settled' : `${formatINR(Math.abs(bal))} ${bal > 0 ? 'owed to you' : 'you owe'}`}
            </p>
            {(data.lentMinor > 0 || data.borrowedMinor > 0) && (
              <p className="muted text-xs mt-1">
                Gave {formatINR(data.lentMinor)} · Got {formatINR(data.borrowedMinor)}
              </p>
            )}
          </div>

          <Tabs tabs={['Expenses', 'Lent & borrowed']} active={tab} onChange={setTab} />

          {/*
            The tab's actions sit above its history rather than under it, so a
            long list never has to be scrolled to reach them. Each is only
            here while there is something to act on.
          */}
          {tab === 'Expenses'
            ? data.expenses.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {/* Every expense they were part of and their share, as a PDF. */}
                  <button className="tag" onClick={printExpenseBill} disabled={printing} aria-busy={printing}>
                    {printing ? 'Preparing…' : 'Print bill'}
                  </button>
                </div>
              )
            : data.ledger.length > 0 &&
              (confirmClear ? (
                <div className="well px-3.5 py-3 mb-3">
                  <p className="text-[13px] leading-relaxed">
                    Clear all {data.ledger.length} entries with {data.person.name}? The balance goes to settled and
                    the history disappears from the app.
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
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {/* Wiping the slate asks first, and the toast offers it back. */}
                  <button
                    className="tag"
                    style={{ color: 'var(--rule-red)' }}
                    onClick={() => setConfirmClear(true)}
                  >
                    Clear all lending history
                  </button>
                  {/* The lending ledger alone as a PDF — never the expense shares. */}
                  <button className="tag" onClick={printBill} disabled={printing} aria-busy={printing}>
                    {printing ? 'Preparing…' : 'Print bill'}
                  </button>
                </div>
              ))}

          {tab === 'Expenses' ? (
            data.expenses.length ? (
              <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                {data.expenses.map((e) => (
                  <ShareRow key={e.id} entry={e} onCategory={openCategory} />
                ))}
              </div>
            ) : (
              <EmptyState title="No shared expenses yet" hint="Tag them on an expense and it shows here." />
            )
          ) : data.ledger.length ? (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {data.ledger.map((e) => (
                <div key={e.id} className="group flex items-center gap-3 py-2.5">
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                    style={{
                      background: e.direction === 'out' ? 'var(--rule-red-soft)' : 'var(--credit-soft)',
                      color: e.direction === 'out' ? 'var(--rule-red)' : 'var(--credit)',
                    }}
                  >
                    {e.direction === 'out' ? '↑' : '↓'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{e.direction === 'out' ? 'I lent' : 'I borrowed'}</p>
                    <p className="muted text-xs truncate">
                      {dayLabel(e.entryDate)}
                      {e.note ? ` · ${e.note}` : ''}
                    </p>
                  </div>
                  <Money minor={e.amountMinor} className="text-sm font-semibold shrink-0" />
                  <span className="reveal flex items-center gap-1 shrink-0">
                    <button
                      className="tag"
                      onClick={() =>
                        setEditing({
                          id: e.id,
                          direction: e.direction,
                          amount: e.amountMinor / 100,
                          amountMinor: e.amountMinor,
                          entryDate: e.entryDate,
                          note: e.note,
                          person: {
                            id: data.person.id,
                            name: data.person.name,
                            avatar: '',
                            color: data.person.color,
                          },
                        })
                      }
                    >
                      Edit
                    </button>
                    <button
                      className="tag"
                      style={{ color: 'var(--rule-red)' }}
                      onClick={() => removeLedgerEntry(e.id)}
                    >
                      Delete
                    </button>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Nothing lent or borrowed" hint="Record it from the People screen." />
          )}

        </>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit entry">
        {editing && (
          <LedgerForm
            key={editing.id}
            existing={editing}
            onSaved={async () => {
              setEditing(null);
              await Promise.all([mutate(), mutateAll((k) => typeof k === 'string' && k.startsWith('/api/'))]);
              toast('Entry updated');
            }}
          />
        )}
      </Modal>
    </Drawer>
  );
}

/* ----------------------------- category drawer ---------------------------- */

type CategoryInsight = {
  category: { id: string; name: string; icon: string; color: string; image?: string | null; monthlyBudgetMinor: number | null };
  month: string;
  monthMinor: number;
  monthCount: number;
  lifetimeMinor: number;
  lifetimeCount: number;
  avgTransactionMinor: number;
  pacedBudgetMinor: number | null;
  projectedMinor: number | null;
  projectionBasis: 'rate' | 'too-lumpy' | 'past-month';
  scope: 'month' | 'lifetime';
  series: { month: string; totalMinor: number; count: number }[];
  transactions: Transaction[];
};

function CategoryInspector({
  id,
  scope,
  onClose,
}: {
  id: string;
  scope: CategoryScope;
  onClose: () => void;
}) {
  const { data, isLoading } = useSWR<CategoryInsight>(
    `/api/insights/category/${id}${scope === 'lifetime' ? '?scope=lifetime' : ''}`,
  );
  const { openPerson } = useInspector();
  const { openAdd } = useShell();
  const lifetime = scope === 'lifetime';
  const saveCategory = useSaveCategory();

  const budget = data?.category.monthlyBudgetMinor ?? null;
  const pct = budget ? Math.min((data!.monthMinor / budget) * 100, 100) : 0;
  const overPace = budget && data?.pacedBudgetMinor ? data.monthMinor > data.pacedBudgetMinor : false;

  return (
    <Drawer
      open
      onClose={onClose}
      title={
        data ? (
          <div className="flex items-center gap-3 min-w-0">
            <CategoryIcon icon={data.category.icon} color={data.category.color} size={40} image={data.category.image} />
            <div className="min-w-0">
              <h2 className="text-base font-semibold truncate">{data.category.name}</h2>
              <span className="micro">{lifetime ? 'All time' : monthLabel(data.month)}</span>
            </div>
          </div>
        ) : (
          <h2 className="text-base font-semibold">Loading…</h2>
        )
      }
    >
      {isLoading || !data ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 mb-4">
            {lifetime ? (
              <>
                <Kpi label="Lifetime">{formatINR(data.lifetimeMinor)}</Kpi>
                <Kpi label="Transactions">{String(data.lifetimeCount)}</Kpi>
                <Kpi label="Months seen">{String(data.series.length)}</Kpi>
                <Kpi label="Busiest month">
                  {data.series.length
                    ? formatINR(Math.max(...data.series.map((m) => m.totalMinor)))
                    : formatINR(0)}
                </Kpi>
              </>
            ) : (
              <>
                <Kpi label="This month">{formatINR(data.monthMinor)}</Kpi>
                <Kpi label="Avg transaction">{formatINR(data.avgTransactionMinor)}</Kpi>
                <Kpi label="Transactions">{String(data.monthCount)}</Kpi>
                {/* Null for a past month, and for a category too lumpy to have
                    a rate — a projection built from one rent charge is fiction. */}
                <Kpi label={data.projectedMinor == null ? 'Lifetime' : 'Projected'}>
                  {data.projectedMinor == null
                    ? formatINR(data.lifetimeMinor)
                    : formatINR(data.projectedMinor)}
                </Kpi>
              </>
            )}
          </div>

          {lifetime ? null : budget ? (
            <div className="mb-5">
              <div className="flex items-baseline justify-between mb-1.5">
                <span className="micro">Monthly budget</span>
                <span className="text-xs num">
                  {formatINR(data.monthMinor)} /{' '}
                  <InlineEdit
                    kind="money"
                    clearable
                    label={`${data.category.name} monthly budget`}
                    value={budget / 100}
                    onSave={(v) => saveCategory(data.category.id, { monthlyBudget: v as number | null })}
                  >
                    {formatINR(budget)}
                  </InlineEdit>
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden relative" style={{ background: 'var(--surface-2)' }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${pct}%`,
                    background: data.monthMinor > budget ? 'var(--rule-red)' : 'var(--credit)',
                    transitionDuration: '150ms',
                  }}
                />
                {/* Where an even burn would have you today. */}
                {data.pacedBudgetMinor != null && (
                  <span
                    className="absolute top-0 bottom-0 w-px"
                    style={{
                      left: `${Math.min((data.pacedBudgetMinor / budget) * 100, 100)}%`,
                      background: 'var(--text)',
                      opacity: 0.55,
                    }}
                    aria-hidden
                  />
                )}
              </div>
              <p className="muted text-xs mt-1.5">
                {overPace
                  ? `Ahead of pace — the marker is where an even burn would put you today.`
                  : `On or under pace for ${monthLabel(data.month)}.`}
              </p>
            </div>
          ) : (
            <p className="muted text-xs mb-5">
              No monthly budget set. Add one in Settings → Categories &amp; Budgets to track pacing.
            </p>
          )}

          {lifetime ? (
            /*
             * MONTH BY MONTH — the bird's-eye view this page was asking for.
             * Transaction-level detail is what the monthly drawer is for, and
             * duplicating it here just made a lifetime page answer a monthly
             * question.
             */
            <>
              <p className="micro mb-2">Month by month</p>
              {data.series.length ? (
                <>
                  <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
                    {data.series.map((m) => (
                      <li key={m.month} className="py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-sm font-medium">{longMonth(m.month)}</span>
                          <span className="flex items-baseline gap-2.5 shrink-0">
                            <span className="micro">×{m.count}</span>
                            <Money minor={m.totalMinor} className="text-sm font-semibold" />
                          </span>
                        </div>
                        <div className="mt-1.5">
                          <ShareBar
                            share={m.totalMinor / Math.max(...data.series.map((x) => x.totalMinor), 1)}
                            color={data.category.color}
                            height={4}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="muted text-xs mt-4 leading-relaxed">
                    Every month this category has appeared in. Open a month from{' '}
                    <strong>This month</strong> to see the entries behind one.
                  </p>
                </>
              ) : (
                <EmptyState title="Nothing recorded yet" />
              )}
            </>
          ) : (
            <>
              <p className="micro mb-2">Transactions</p>
              {data.transactions.length ? (
                <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {data.transactions.map((t) => (
                    /*
                     * The row opens the edit sheet. Finding a miscategorised
                     * entry here and having to go and find it again in the
                     * ledger was the drawer stopping one step short.
                     */
                    <button
                      key={t.id}
                      className="row w-full text-left flex items-center gap-3 py-2.5 -mx-2 px-2 rounded-lg"
                      onClick={async () => {
                        try {
                          const full = await api.get<Expense>(`/api/expenses/${t.id}`);
                          onClose();
                          openAdd(full);
                        } catch {
                          /* the row simply does not open */
                        }
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{t.note || data.category.name}</p>
                        <p className="muted text-xs truncate flex items-center gap-1.5">
                          {dayLabel(t.date)}
                          {t.people.map((p) => (
                            <span
                              key={p.id}
                              role="button"
                              tabIndex={0}
                              className="tag !py-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                openPerson(p.id);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation();
                                  openPerson(p.id);
                                }
                              }}
                            >
                              {p.name}
                            </span>
                          ))}
                        </p>
                      </div>
                      <Money minor={t.amountMinor} className="text-sm font-semibold shrink-0" />
                      <span className="micro reveal shrink-0" style={{ color: 'var(--accent)' }}>
                        edit
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState title="Nothing this month" />
              )}
            </>
          )}
        </>
      )}
    </Drawer>
  );
}

/** '2026-08' → 'August 2026'. Spelled out, because this list spans years. */
function longMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
