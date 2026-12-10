'use client';

import { useMemo } from 'react';
import useSWR from 'swr';
import { currentMonth, monthLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { MonthlyPlan, Sweep, SavedMonth } from '@/lib/plan';
import type { CalendarDay } from '@/lib/analytics';
import type { Fund } from '@/lib/funds';
import {
  Card,
  Disclosure,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PageHeader,
  SectionHead,
} from '@/components/ui';
import { CategoryLifetime } from '@/components/category-lifetime';
import { SweepCard, type LifetimeTallyRow } from '@/components/plan-cards';
import { SpendCalendar } from '@/components/spend-calendar';
import { useInspector } from '@/components/inspector';
import { HomeOrb, type OrbMetric } from '@/components/home-orb';
import { StatCards, type StatCard } from '@/components/home-cards';
import { YearOverYear, yearsOf } from '@/components/lifetime-parts';

type CategoryTotal = {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  totalMinor: number;
  count: number;
  firstDate: string | null;
};

/* One drawing each; all of them are stroked paths on a 24-unit grid. */
const GLYPH = {
  /* a wallet with its clasp */
  hand: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  /* an arrow dropping into a tray */
  earned: 'M12 3v11M8 10l4 4 4-4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2',
  /* an arrow lifting out of a tray */
  spent: 'M12 15V4M8 8l4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2',
  /* a rising line on its axes */
  invested: 'M3 3v16a2 2 0 0 0 2 2h16M7 15l4-4 3 3 6-7M16 7h4v4',
  /* a piggy bank */
  saved: 'M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5zM2 9v1c0 1.1.9 2 2 2h1M16 11h.01',
};

/**
 * HOME — the whole picture, over everything.
 *
 *   – the dial: earned, spent, saved, invested and cash in hand, all lifetime,
 *     one figure at a time, each with its own curve to slide along;
 *   – the same five in cards, with their share of what was earned;
 *   – what it has all gone on, and every day.
 *
 * The month-by-month charts are the dial's curves, so they are not drawn a
 * second time. Activity, goals, people and a single month's breakdown live on
 * their own pages; browsing other months is the Month tab.
 */
export default function DashboardPage() {
  const nowMonth = currentMonth();
  const { openCategory } = useInspector();

  const life = useSWR<LifetimeTallyRow>('/api/analytics/lifetime');
  const plan = useSWR<MonthlyPlan & { sweep: Sweep }>(`/api/plan?month=${nowMonth}`);
  const saved = useSWR<{ items: SavedMonth[] }>('/api/analytics/savings?months=24');
  const funds = useSWR<{ items: Fund[] }>(`/api/funds?month=${nowMonth}`);
  const peers = useSWR<{ netMinor: number; owedToMeMinor: number; owedByMeMinor: number }>('/api/ledger');
  const cats = useSWR<{ items: CategoryTotal[] }>('/api/analytics/category-totals');
  const calendar = useSWR<{ firstDate: string | null; days: CalendarDay[] }>('/api/analytics/calendar');

  const rows = useMemo(() => saved.data?.items ?? [], [saved.data]);

  /* ----- the orb's five figures — all of them lifetime ----- */
  const months = life.data?.months ?? 0;
  const avg = (minor: number) => (months > 0 ? `avg ${formatINR(Math.round(minor / months), { compact: true })}/mo` : undefined);
  const lifeNote = months ? `across ${months} ${months === 1 ? 'month' : 'months'}` : 'since you started';
  /*
   * THE FIVE FIGURES
   *
   *     earned    all income
   *     invested  money in investment categories, goals not counted (they are their own thing)
   *     spent     your own spending (friends' shares of bills left out) + invested
   *     saved     earned − spent
   *     cash      earned − spent − lent and not returned + borrowed and not repaid − in goals
   *
   * A goal deposit is booked as an investment, so it is taken out of "invested" here and
   * counted once, as what is in the goals now (deposits less anything taken back out).
   */
  const goalsMinor = (funds.data?.items ?? []).reduce((t, f) => t + f.savedMinor, 0);
  const lentMinor = peers.data?.owedToMeMinor ?? 0;
  const borrowedMinor = peers.data?.owedByMeMinor ?? 0;
  /* What you spent yourself: a friend's share of a bill is money lent, not money spent. */
  const ownMinor = life.data ? life.data.outMinor - life.data.shareMinor : 0;
  const investedMinor = life.data ? life.data.investedMinor - life.data.goalMinor : 0;
  const spentMinor = life.data ? ownMinor + investedMinor : 0;
  const savedMinor = life.data ? life.data.inMinor - spentMinor : 0;
  const handMinor = life.data ? savedMinor - lentMinor + borrowedMinor - goalsMinor : 0;
  const money = (minor: number) => `${minor < 0 ? '−' : ''}${formatINR(Math.abs(minor), { compact: true })}`;
  const parts = `${money(goalsMinor)} in goals · ${money(handMinor)} in hand · ${money(lentMinor)} with friends${borrowedMinor ? ` · less ${money(borrowedMinor)} borrowed` : ''}`;

  const metrics = useMemo<OrbMetric[]>(() => {
    const last12 = rows.slice(-12);
    const names = last12.map((r) => monthLabel(r.month).split(' ')[0].slice(0, 3));
    const L = life.data;
    const share = (x: number) => (L && L.inMinor > 0 ? Math.round((x / L.inMinor) * 100) : null);
    const pct = (x: number, what: string) => (share(x) != null ? `${share(x)}% of ${what}` : lifeNote);

    return [
      {
        key: 'earned',
        label: 'Total earned',
        sub: lifeNote,
        valueMinor: L?.inMinor ?? 0,
        series: last12.map((r) => r.inMinor),
        labels: names,
        chip: L ? avg(L.inMinor) : undefined,
        glyph: GLYPH.earned,
      },
      {
        key: 'spent',
        label: 'Total spent',
        sub: L ? `${money(ownMinor)} spending + ${money(investedMinor)} invested` : lifeNote,
        valueMinor: spentMinor,
        series: last12.map((r) => r.outMinor + r.investedMinor - r.goalMinor),
        labels: names,
        chip: L ? avg(spentMinor) : undefined,
        glyph: GLYPH.spent,
      },
      {
        key: 'hand',
        label: 'Cash in hand',
        sub: 'free to spend, after spending, investing, goals and lending',
        valueMinor: handMinor,
        series: last12.map((r) => r.inMinor - r.outMinor - r.investedMinor),
        labels: names,
        chip: L ? avg(handMinor) : undefined,
        glyph: GLYPH.hand,
      },
      {
        key: 'invested',
        label: 'Total invested',
        sub: L ? pct(investedMinor, 'everything earned') : lifeNote,
        valueMinor: investedMinor,
        series: last12.map((r) => r.investedMinor - r.goalMinor),
        labels: names,
        chip: L ? avg(investedMinor) : undefined,
        glyph: GLYPH.invested,
      },
      {
        key: 'saved',
        label: 'Total saved',
        sub: parts,
        valueMinor: savedMinor,
        series: last12.map((r) => r.inMinor - r.outMinor - r.investedMinor + r.goalMinor),
        labels: names,
        chip: L ? avg(savedMinor) : undefined,
        glyph: GLYPH.saved,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lifeNote/avg derive from life.data and months
  }, [rows, life.data, months, handMinor, savedMinor, spentMinor, investedMinor, parts]);

  /* ----- the lifetime, in five cards ----- */
  const cards = useMemo<StatCard[]>(() => {
    const L = life.data;
    if (!L) return [];
    const share = (x: number) => (L.inMinor > 0 ? Math.round((x / L.inMinor) * 100) : null);
    const since = L.firstMonth ? `since ${monthLabel(L.firstMonth)}` : 'since you started';
    const per = (x: number) => (months > 0 ? `avg ${formatINR(Math.round(x / months), { compact: true })} a month` : since);
    const mk = (key: string, label: string, glyph: string, amountMinor: number, tone: 'good' | 'bad' | 'quiet'): StatCard => {
      const p = share(amountMinor);
      return {
        key,
        label,
        glyph,
        amountMinor,
        chip: p != null ? { text: `${p}%`, tone } : undefined,
        note: p != null ? 'of everything earned' : since,
        sub: per(amountMinor),
      };
    };
    const hand = handMinor;
    return [
      { key: 'in', label: 'Earned', glyph: GLYPH.earned, amountMinor: L.inMinor, chip: { text: `${months} ${months === 1 ? 'month' : 'months'}`, tone: 'quiet' }, note: since, sub: per(L.inMinor) },
      mk('out', 'Spent', GLYPH.spent, spentMinor, 'quiet'),
      { ...mk('kept', 'Saved', GLYPH.saved, savedMinor, savedMinor >= 0 ? 'good' : 'bad'), sub: parts },
      mk('inv', 'Invested', GLYPH.invested, investedMinor, 'good'),
      mk('hand', 'Cash in hand', GLYPH.hand, hand, hand >= 0 ? 'good' : 'bad'),
    ];
  }, [life.data, months, handMinor, savedMinor, spentMinor, investedMinor, parts]);

  if (life.error) return <ErrorState message={life.error.message} onRetry={() => life.mutate()} />;

  const years = yearsOf(rows);
  const hasHistory = (life.data?.months ?? 0) > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Your money"
        sub="Everything you have earned, spent, invested and kept since you started."
      />

      {/* last month's underspend, before it evaporates — the one thing here that asks something of you */}
      {plan.data && <SweepCard sweep={plan.data.sweep} funds={plan.data.funds} />}

      {!life.data ? (
        <Card>
          <ListSkeleton rows={5} />
        </Card>
      ) : !hasHistory ? (
        <Card>
          <EmptyState title="Nothing here yet" hint="Add your first income and expense and this page fills in — what you have earned, spent, invested and kept, and what is left to spend." />
        </Card>
      ) : (
        <>
          <section>
            <HomeOrb metrics={metrics} initial={2} />
          </section>

          <section>
            <SectionHead label="Since you started" />
            <StatCards cards={cards} tag="Lifetime" />
          </section>

          <section>
            <SectionHead label="What it has all gone on" />
            {!cats.data ? (
              <ListSkeleton rows={5} />
            ) : cats.data.items.length ? (
              <CategoryLifetime
                items={cats.data.items}
                onPick={(id) => openCategory(id, 'lifetime')}
              />
            ) : (
              <EmptyState compact title="Nothing logged yet" />
            )}
          </section>

          {calendar.data?.firstDate && (
            <section>
              <SectionHead label="Every day" />
              <SpendCalendar firstDate={calendar.data.firstDate} days={calendar.data.days} />
            </section>
          )}

          {years.length >= 2 && (
            <Card className="!p-0 overflow-clip">
              <Disclosure title="Year on year" summary={<span className="muted">{years.length} years</span>}>
                <YearOverYear years={years} />
              </Disclosure>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
