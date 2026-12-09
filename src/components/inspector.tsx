'use client';

import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import useSWR from 'swr';
import { api } from '@/lib/client';
import { formatINR } from '@/lib/money';
import { dayLabel, monthLabel } from '@/lib/dates';
import type { Transaction } from '@/lib/transactions';
import type { Expense } from '@/lib/types';
import { Drawer } from './drawer';
import { ListSkeleton, EmptyState, Money } from './ui';
import { PersonSheet } from './person-sheet';
import type { Origin } from './fly-avatar';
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
  | { type: 'person'; id: string; origin?: Origin }
  | { type: 'category'; id: string; scope: CategoryScope }
  | null;

const Ctx = createContext<{
  /** `origin` is where on screen the person was — a planet, say — so the panel can fly their face in from there. */
  openPerson: (id: string, origin?: Origin) => void;
  openCategory: (id: string, scope?: CategoryScope) => void;
  close: () => void;
}>({ openPerson: () => {}, openCategory: () => {}, close: () => {} });

export const useInspector = () => useContext(Ctx);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [entity, setEntity] = useState<Entity>(null);

  const openPerson = useCallback((id: string, origin?: Origin) => setEntity({ type: 'person', id, origin }), []);
  const openCategory = useCallback(
    (id: string, scope: CategoryScope = 'month') => setEntity({ type: 'category', id, scope }),
    [],
  );
  const close = useCallback(() => setEntity(null), []);

  return (
    <Ctx.Provider value={{ openPerson, openCategory, close }}>
      {children}
      {entity?.type === 'person' && (
        <PersonSheet
          key={entity.id}
          id={entity.id}
          origin={entity.origin}
          onClose={close}
          onOpenCategory={(cid) => openCategory(cid)}
        />
      )}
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
      glass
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
