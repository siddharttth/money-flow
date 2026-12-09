'use client';

import { useRef, useState } from 'react';
import useSWR from 'swr';
import { currentMonth, monthsBetween, todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { api } from '@/lib/client';
import type { Expense } from '@/lib/types';
import type { InvestmentSummary } from '@/lib/investments';
import type { Fund } from '@/lib/funds';
import {
  Card,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PageHeader,
} from '@/components/ui';
import { useShell } from '@/components/app-shell';
import { GoalPasses } from '@/components/goal-passes';
import { InvestmentTree } from '@/components/invest-tree';
import { useSaveCategory } from '@/components/plan-cards';
import { GoalModal } from '@/components/goal-modal';

/**
 * Where the money that is not spending goes.
 *
 * Everything on this screen is the same expense rows the rest of the app
 * reads, filtered to categories marked as investments — which is why nothing
 * here needed a new table and why re-marking a category moves its whole
 * history across in one step.
 *
 * It reports contributions, not returns. The app has no price data, and a
 * made-up growth figure is the one number a ledger cannot afford to print.
 */
export default function InvestmentsPage() {
  const month = currentMonth();
  const [newGoal, setNewGoal] = useState(false);
  const [walletMode, setWalletMode] = useState<'closed' | 'stack' | 'card'>('closed');
  const [treeActive, setTreeActive] = useState(false);
  const treeWasIdle = useRef(false);
  const { openAdd, openGoalAdd, openGoalWithdraw, toast } = useShell();

  const { data, error, mutate } = useSWR<InvestmentSummary>(`/api/analytics/investments?month=${month}`);
  const funds = useSWR<{ items: Fund[] }>(`/api/funds?month=${month}`);

  if (error) return <ErrorState message={error.message} onRetry={() => mutate()} />;

  /* A contribution recorded wrong is fixed where it is seen: the row opens
     the same edit sheet the ledger uses, with the whole entry loaded. */
  async function editContribution(id: string) {
    try {
      openAdd(await api.get<Expense>(`/api/expenses/${id}`));
    } catch {
      toast('Could not open that entry', 'error');
    }
  }

  const saveCategory = useSaveCategory();
  async function removeGoal(f: Fund) {
    try {
      await saveCategory(f.categoryId, { target: null, targetDate: null });
      await funds.mutate();
      toast(`${f.name} removed — deposits kept under Investments`);
    } catch {
      toast('Could not remove that card', 'error');
    }
  }
  const goals = funds.data?.items ?? [];
  const savedAll = goals.reduce((t, f) => t + f.savedMinor, 0);
  const targetAll = goals.reduce((t, f) => t + f.targetMinor, 0);
  /* The tree is the investing that is not a goal. Money in a goal already has
     its own card above, and counting it twice would grow the tree for it too. */
  const plain: InvestmentSummary | null = (() => {
    if (!data) return null;
    const ids = new Set(goals.map((f) => f.categoryId));
    const byCategory = data.byCategory.filter((c) => !ids.has(c.categoryId));
    return {
      ...data,
      byCategory,
      recent: data.recent.filter((e) => !ids.has(e.category.id)),
      lifetimeMinor: byCategory.reduce((t, c) => t + c.totalMinor, 0),
      contributionCount: byCategory.reduce((t, c) => t + c.count, 0),
      firstDate: null,
    };
  })();
  /* How long the tree has been growing: from the earliest deposit known to now. */
  const treeSince = plain?.recent.length ? plain.recent.reduce((m, e) => (e.date < m ? e.date : m), plain.recent[0].date) : null;
  const treeMonths = treeSince ? Math.max(1, monthsBetween(treeSince, todayISO())) : 0;
  const inGoals = goals.reduce((t, f) => t + f.savedMinor, 0);
  const goalIds = new Set(goals.map((f) => f.categoryId));
  const others = (data?.byCategory ?? []).filter((c) => !goalIds.has(c.categoryId));
  const elsewhere = Math.max(0, (data?.lifetimeMinor ?? 0) - inGoals);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Savings"
        title="Goals & investments"
        sub="A card for everything you are saving towards, and a tree for the rest you put away."
      />

      {/* The wallet and the tree side by side. Whichever you are using takes the
          focus and the other fades, until you tap somewhere else. */}
      <div className="gi" data-focus={walletMode !== 'closed' ? 'wallet' : treeActive ? 'tree' : 'none'}>
        <section className="gi-col gi-wallet">
          {goals.length ? (
            <div className="gi-body">
              <GoalPasses
                funds={goals}
                onAdd={openGoalAdd}
                onNew={() => setNewGoal(true)}
                onWithdraw={openGoalWithdraw}
                onEditPayment={editContribution}
                onRemove={removeGoal}
                onModeChange={setWalletMode}
              />
            </div>
          ) : (
            <Card>
              <EmptyState
                title="No goals yet"
                hint="A goal is an investment category with a target on it — a bike, an emergency buffer, a trip. Give one a target and this screen works out the monthly pace you need to land it on time."
                action={
                  <button className="btn btn-primary" onClick={() => setNewGoal(true)}>
                    New goal
                  </button>
                }
              />
            </Card>
          )}
          {goals.length > 0 && (
            <>
              <p className="gi-cap">
                {walletMode === 'closed' ? 'Tap for goals' : walletMode === 'stack' ? 'Tap a card for its details' : 'Tap anywhere else to put the cards away'}
              </p>
              <p className="gi-stat num">
                <span className="font-semibold">{formatINR(savedAll)}</span>
                <span className="muted"> / {formatINR(targetAll)}</span>
              </p>
            </>
          )}
        </section>

        {/* Anywhere in the tree's half of the screen opens it — but only if it was
            at rest when the press began, so a tap that closes it cannot also
            reopen it. */}
        <section
          className="gi-col gi-tree"
          onPointerDownCapture={() => {
            treeWasIdle.current = !treeActive && walletMode === 'closed';
          }}
          onClick={() => {
            if (treeWasIdle.current) setTreeActive(true);
          }}
        >
          {plain && funds.data ? (
            <div className="gi-body">
              <InvestmentTree data={plain} onEdit={editContribution} open={treeActive} onOpenChange={setTreeActive} />
            </div>
          ) : (
            <ListSkeleton rows={4} />
          )}
          {plain && funds.data && (
            <>
              <p className="gi-cap">{treeActive ? 'Tap a leaf for its deposit' : 'Tap for investments'}</p>
              <p className="gi-stat num">
                {plain.lifetimeMinor > 0 ? (
                  <>
                    <span className="font-semibold">{formatINR(plain.lifetimeMinor)}</span>
                    <span className="muted"> put in over {treeMonths} {treeMonths === 1 ? 'month' : 'months'}</span>
                  </>
                ) : (
                  <span className="muted">Nothing planted yet</span>
                )}
              </p>
            </>
          )}
        </section>
      </div>

      <GoalModal
        open={newGoal}
        onClose={() => setNewGoal(false)}
        onDone={async (msg) => {
          await Promise.all([funds.mutate(), mutate()]);
          toast(msg);
          setNewGoal(false);
        }}
      />
    </div>
  );
}
