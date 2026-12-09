'use client';

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import useSWR from 'swr';
import { qs } from '@/lib/client';
import { currentMonth, dayLabel, monthLabel, monthRange, shiftMonth, todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { Category, CategoryStat, Expense, ExpenseList, Person, PersonStat, Summary } from '@/lib/types';
import type { Flow } from '@/lib/flow';
import type { InvestmentSummary } from '@/lib/investments';
import {
  Card,
  Delta,
  EmptyState,
  Insight,
  ListSkeleton,
  Modal,
  Money,
  PageHeader,
  SectionHead,
  Segmented,
  StatStrip,
} from '@/components/ui';
import { MonthPicker } from '@/components/month-picker';
import { DayBars, DeltaBar, FlowCurve, ShareBar, WeekdayBars, type FlowPoint } from '@/components/graph';
import { CategoryLifetime } from '@/components/category-lifetime';
import { PeopleFilter } from '@/components/people-filter';
import type { Transaction } from '@/lib/transactions';
import { BreakdownList } from '@/components/breakdown';
import { useShell } from '@/components/app-shell';
import { useInspector } from '@/components/inspector';
import { CategoryIcon } from '@/components/icons';
import { Collapse, CountMoney, InlineEdit, useCrossing, useGrowClass, useMotionOk, usePulseOnChange } from '@/components/motion';
import { useSaveCategory } from '@/components/plan-cards';

export default function AnalyticsPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      }
    >
      <AnalyticsInner />
    </Suspense>
  );
}

/**
 * Everything the month can be asked, in the order the questions occur:
 * how much and how fast, when, on what, with whom, and how that compares to
 * the months behind it. Every figure here is derived from the same expense
 * rows — nothing is stored, and the person dimension is kept out of the flow
 * arithmetic so it can never inflate a total.
 */
function AnalyticsInner() {
  const search = useSearchParams();
  const [month, setMonth] = useState(search.get('month') ?? currentMonth());
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [drill, setDrill] = useState<CategoryStat | null>(null);
  /* Held here, not in the card, so the strip's Typical entry can open Entry
     sizes. Starts from ?tab= — where the dashboard's Typical entry lands. */
  const [tab, setTab] = useState<CloserTab>(() => {
    const t = search.get('tab');
    return t === 'sizes' || t === 'trends' || t === 'rhythm' || t === 'people' ? t : 'categories';
  });
  /* The day picked on the curve, whose entries are shown under it. */
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const { openPerson, openCategory } = useInspector();

  const { start, end } = monthRange(month);
  const people = useSWR<{ items: Person[] }>('/api/people');
  const summary = useSWR<Summary>(`/api/analytics/summary?month=${month}`);
  const flow = useSWR<Flow>(`/api/analytics/flow?month=${month}`);
  const cats = useSWR<{ items: CategoryStat[]; grandTotalMinor: number }>(
    `/api/analytics/categories${qs({ month, personIds })}`,
  );
  const ppl = useSWR<{ people: PersonStat[]; unassignedMinor: number; grandTotalMinor: number }>(
    `/api/analytics/people?month=${month}`,
  );
  const daily = useSWR<{ items: { date: string; totalMinor: number }[] }>(
    `/api/analytics/daily${qs({ month, personIds })}`,
  );
  const invest = useSWR<InvestmentSummary>(`/api/analytics/investments?month=${month}`);

  const s = summary.data;
  const f = flow.data;
  const filtered = personIds.length > 0;

  /* The two ways of slicing the month, as the first two tabs. */
  const categoriesNode = (
    <div className="p-4 sm:p-5">
      {/* The person filter reshapes the categories — the one place crossing the two is worth asking.
          Two choices on the surface; the names are behind the second, in a sheet. */}
      <div className="mb-5">
        <PeopleFilter people={people.data?.items ?? []} selected={personIds} onChange={setPersonIds} />
      </div>
      {!cats.data ? (
        <ListSkeleton rows={5} />
      ) : cats.data.items.length ? (
        <>
          <CategoryLifetime
            items={cats.data.items}
            onPick={(id) => setDrill(cats.data!.items.find((c) => c.categoryId === id) ?? null)}
          />
          {f && !filtered && (
            <p className="muted text-[12.5px] mt-5">
              Three categories carry <span className="num">{Math.round(f.concentration.top3Share * 100)}%</span> of the month,
              spread across <span className="num">{f.concentration.activeCategories}</span> in use.
            </p>
          )}
        </>
      ) : (
        <EmptyState compact title="No data for this period" />
      )}
    </div>
  );

  const peopleNode = (
    <div className="p-4 sm:p-5">
      {!ppl.data ? (
        <ListSkeleton rows={5} />
      ) : ppl.data.people.length ? (
        <>
          <BreakdownList
            items={ppl.data.people.map((p) => ({
              id: p.personId,
              name: p.name,
              color: p.color,
              totalMinor: p.totalMinor,
              count: p.count,
            }))}
            onPick={openPerson}
          />
          {ppl.data.unassignedMinor > 0 && (
            <div className="flex items-baseline justify-between gap-3 mt-3 pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
              <span className="text-[13px] muted">Nobody tagged</span>
              <Money minor={ppl.data.unassignedMinor} className="text-[13px] font-semibold" />
            </div>
          )}
          <p className="muted text-[12px] mt-4 leading-relaxed">
            Each person&rsquo;s share of the same <span className="num">{formatINR(ppl.data.grandTotalMinor)}</span>. A ₹75
            dinner with three people puts ₹25 against each.
          </p>
        </>
      ) : (
        <EmptyState compact title="No people tagged yet" />
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="This month"
        title={monthLabel(month)}
        actions={<MonthPicker month={month} onChange={setMonth} />}
      />

      {/* ---------- The month: the headline, four facts, and the curve ----------
          One card. On the left what the month is and four things worth knowing about it; on the
          right the curve, drawn quietly. A tap on the line picks a day and its entries open right
          under it. */}
      <Card
        className={`!p-5 sm:!p-6 glow-card bloom-lg ${
          f?.pace.deltaPct == null ? '' : f.pace.deltaPct > 0 ? 'bloom-danger' : 'bloom-credit'
        }`}
      >
        <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,17.5rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] gap-x-10 gap-y-6 items-start">
          <div className="lg:col-start-1 lg:row-start-1">
            {f ? (
              <>
                <p className="label mb-2">Total spent</p>
                <p className="flex items-baseline gap-2">
                  <CountMoney
                    minor={f.pace.spentMinor}
                    className="text-[2.4rem] sm:text-[2.7rem] font-bold leading-none tracking-tight"
                  />
                </p>
                <div className="mt-3 flex items-center gap-2.5 flex-wrap">
                  <Delta pct={f.pace.deltaPct} suffix="vs last month" />
                </div>
                <p className="muted text-[12.5px] mt-2.5">
                  <span className="num">{formatINR(f.pace.perDayMinor)}</span> a day ·{' '}
                  <span className="num">{f.tickets.count}</span> {f.tickets.count === 1 ? 'transaction' : 'transactions'}
                </p>

              </>
            ) : (
              <ListSkeleton rows={5} />
            )}
          </div>

          <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2">
            {f && f.cumulative.length >= 2 ? (
              <>
                <h3 className="text-[15px] font-semibold mb-4">Flow curve</h3>
                <FlowCurve
                  clean
                  dated
                  live={f.isCurrentMonth}
                  names={{
                    current: monthLabel(month).split(' ')[0],
                    previous: monthLabel(shiftMonth(month, -1)).split(' ')[0],
                  }}
                  points={f.cumulative}
                  monthDays={f.pace.monthDays}
                  height={240}
                  onSelect={(p) => setPickedDay((d) => (d === p.date ? null : p.date))}
                  pinned={pickedDay}
                />
                <p className="muted text-[12px] mt-3">
                  Green is where you are under last month, red where you are over. Tap the line to see a day.
                </p>
                <Collapse open={!!pickedDay}>
                  {pickedDay && (
                    <DayPanel date={pickedDay} points={f.cumulative} onClose={() => setPickedDay(null)} />
                  )}
                </Collapse>
              </>
            ) : (
              <EmptyState title="Not enough data yet" hint="Two days of spending draws the first curve." />
            )}
          </div>
          <div className="lg:col-start-1 lg:row-start-2">
            {f && (
              <>
                {/* Four things the headline does not say. */}
                <ul className="grid grid-cols-2 gap-x-5 lg:grid-cols-1 lg:border-t" style={{ borderColor: 'var(--border)' }}>
                  {(
                    [
                      {
                        label: f.isCurrentMonth ? 'Where you will land' : 'Month total',
                        value: formatINR(f.isCurrentMonth ? f.pace.projectedMinor : f.pace.spentMinor),
                        sub:
                          f.pace.prevFullMinor > 0
                            ? `${(f.isCurrentMonth ? f.pace.projectedMinor : f.pace.spentMinor) > f.pace.prevFullMinor ? 'above' : 'below'} last month's ${formatINR(f.pace.prevFullMinor, { compact: true })}`
                            : f.isCurrentMonth
                              ? 'at the current rate'
                              : undefined,
                        tone:
                          f.isCurrentMonth && f.pace.prevFullMinor > 0 && f.pace.projectedMinor > f.pace.prevFullMinor
                            ? 'var(--rule-red)'
                            : undefined,
                      },
                      {
                        label: 'Pace',
                        value: f.pace.deltaPct != null ? `${f.pace.deltaPct > 0 ? '+' : ''}${f.pace.deltaPct.toFixed(1)}%` : '—',
                        sub:
                          f.pace.deltaPct != null
                            ? `${formatINR(Math.abs(f.pace.spentMinor - f.pace.prevSameDayMinor), { compact: true })} ${
                                f.pace.spentMinor >= f.pace.prevSameDayMinor ? 'faster' : 'slower'
                              } than ${monthLabel(shiftMonth(month, -1)).split(' ')[0]} by now`
                            : 'nothing to compare',
                        tone: f.pace.deltaPct == null ? undefined : f.pace.deltaPct > 0 ? 'var(--rule-red)' : 'var(--credit)',
                        onClick: () => setMonth(shiftMonth(month, -1)),
                      },
                      {
                        label: 'Biggest day',
                        value: formatINR(f.cadence.busiest?.totalMinor ?? 0),
                        sub: f.cadence.busiest ? dayLabel(f.cadence.busiest.date) : undefined,
                        onClick: f.cadence.busiest ? () => setPickedDay(f.cadence.busiest!.date) : undefined,
                      },
                      {
                        label: 'Typical entry',
                        value: formatINR(f.tickets.medianMinor),
                        sub: `median of ${f.tickets.count} · mean ${formatINR(f.tickets.averageMinor)}`,
                        onClick:
                          f.tickets.count > 0
                            ? () => {
                                setTab('sizes');
                                document.getElementById('closer-look')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                              }
                            : undefined,
                      },
                    ] as { label: string; value: string; sub?: string; tone?: string; onClick?: () => void }[]
                  ).map((r) => {
                    const body = (
                      <>
                        <span className="flex flex-col gap-0.5 lg:flex-row lg:items-baseline lg:justify-between lg:gap-3">
                          <span className="text-[12.5px] lg:text-[13px] muted">{r.label}</span>
                          <span className="num text-[17px] lg:text-[15px] font-semibold" style={r.tone ? { color: r.tone } : undefined}>
                            {r.value}
                          </span>
                        </span>
                        {r.sub && <span className="muted text-[11.5px] leading-snug block mt-1 lg:mt-0.5 lg:text-right">{r.sub}</span>}
                      </>
                    );
                    return (
                      <li key={r.label} className="border-t lg:border-t-0 lg:border-b" style={{ borderColor: 'var(--border)' }}>
                        {r.onClick ? (
                          <button type="button" className="row w-full text-left py-3.5 lg:py-3" onClick={r.onClick}>
                            {body}
                          </button>
                        ) : (
                          <div className="py-3.5 lg:py-3">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </div>
      </Card>

      {/*
        ---------- Budgets ----------
        Moved here from Settings. Setting a limit is configuration; watching a
        bar fill against it is the most actionable thing a month has to say,
        and it was three taps deep on a screen nobody opens except to change
        something.
      */}
      <BudgetSection month={month} />

      {/* ---------- The month, read five ways ----------
          Categories and people first; then the rhythm, the trends and the ticket sizes, the
          deeper reading of the month — asked less often than the hero or the
          budgets, so they share one card and show one at a time. Each tab
          keeps the gate its section always had. */}
      <CloserLook
        flow={f}
        daily={daily.data?.items}
        openCategory={openCategory}
        tab={tab}
        onTab={setTab}
        categories={categoriesNode}
        people={peopleNode}
      />

      {/* ---------- Money that is not spending ----------
          Investing and lending are kept out of every figure above. They get one quiet line,
          not a card each. */}
      {((invest.data?.monthMinor ?? 0) > 0 || (f && f.ledger.entryCount > 0)) && (
        <div
          className="flex flex-wrap items-baseline gap-x-8 gap-y-2 px-1 pt-4 border-t text-[13px]"
          style={{ borderColor: 'var(--border)' }}
        >
          <span className="micro">Kept out of spending</span>
          {(invest.data?.monthMinor ?? 0) > 0 && (
            <Link href="/goals" className="inline-flex items-baseline gap-1.5">
              <span className="muted">Invested</span>
              <span className="num font-semibold" style={{ color: 'var(--credit)' }}>
                {formatINR(invest.data!.monthMinor)}
              </span>
            </Link>
          )}
          {f && f.ledger.entryCount > 0 && (
            <>
              <span className="inline-flex items-baseline gap-1.5">
                <span className="muted">Lent out</span>
                <span className="num font-semibold" style={{ color: 'var(--rule-red)' }}>
                  {formatINR(f.ledger.lentMinor)}
                </span>
              </span>
              <span className="inline-flex items-baseline gap-1.5">
                <span className="muted">Received</span>
                <span className="num font-semibold" style={{ color: 'var(--credit)' }}>
                  {formatINR(f.ledger.borrowedMinor)}
                </span>
              </span>
            </>
          )}
        </div>
      )}

      <CategoryDrilldown
        category={drill}
        start={start}
        end={end}
        personIds={personIds}
        onClose={() => setDrill(null)}
      />
    </div>
  );
}


/**
 * The deeper reading of the month, one tab at a time. A tab exists only when
 * its section would have been drawn — Category trends is withheld in a first
 * month, Entry sizes in a month with no entries — so a tab is never a door
 * to an empty room.
 */
type CloserTab = 'categories' | 'people' | 'rhythm' | 'trends' | 'sizes';

function CloserLook({
  flow: f,
  daily,
  openCategory,
  tab,
  onTab,
  categories,
  people,
}: {
  categories: ReactNode;
  people: ReactNode;
  flow: Flow | undefined;
  daily: { date: string; totalMinor: number }[] | undefined;
  openCategory: (id: string) => void;
  tab: CloserTab;
  onTab: (t: CloserTab) => void;
}) {
  type Tab = CloserTab;
  const motionOk = useMotionOk();
  const router = useRouter();

  const options: { value: Tab; label: string }[] = [
    { value: 'categories', label: 'Categories' },
    { value: 'people', label: 'People' },
    { value: 'rhythm', label: 'Rhythm' },
  ];
  if (f && f.momentum.some((m) => !m.isNew)) options.push({ value: 'trends', label: 'Category trends' });
  if (f && f.tickets.count > 0) options.push({ value: 'sizes', label: 'Entry sizes' });
  // A month change can take the open tab away; fall back rather than go blank.
  const active: Tab = options.some((o) => o.value === tab) ? tab : 'categories';

  return (
    <div id="closer-look" className="scroll-mt-24">
      <Card className="!p-0 overflow-clip">
        {/* Keyed on the tab, so switching fades the new contents in — once
            the page is up; the first render just appears. */}
        <div key={active} className={motionOk ? 'tab-fade' : undefined}>
        {options.length > 1 && (
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 scroll-x">
            <Segmented options={options} value={active} onChange={onTab} />
          </div>
        )}

        {active === 'categories' && categories}
        {active === 'people' && people}

        {active === 'rhythm' && (
          /* Two halves of one card, stretched to the same height. The chart
             takes whatever height is left over, so the figures under it sit
             on the same line as the weekday axis instead of floating under a
             short chart with a gap below. */
          <div className="grid grid-cols-1 lg:grid-cols-2">
            <div className="p-4 sm:p-5 min-w-0 flex flex-col">
              <h3 className="text-[15px] font-semibold mb-1">What a weekday costs</h3>
              {/* The denominator is every Thursday that has happened, not the
                  Thursdays you spent on — see the note in flow.ts. */}
              <p className="muted text-[12px] mb-4">
                Total on each weekday, divided by how many of them have happened this month.
              </p>
              {f && f.weekday.some((w) => w.avgMinor > 0) ? (
                <div className="mt-auto">
                  <PeakWeekday flow={f} lead />
                  <WeekdayBars data={f.weekday} />
                </div>
              ) : (
                <EmptyState compact title="No spending to place yet" />
              )}
            </div>

            <div
              className="p-4 sm:p-5 min-w-0 flex flex-col border-t lg:border-t-0 lg:border-l"
              style={{ borderColor: 'var(--border)' }}
            >
              <h3 className="text-[15px] font-semibold mb-1">Day by day</h3>
              <p className="muted text-[12px] mb-4">Each bar is one calendar day; the gold one is the heaviest.</p>
              {f && daily?.length ? (
                <>
                  <div className="flex-1 min-h-0 flex flex-col">
                    <DayBars
                      fill
                      onPick={(date) => router.push(`/expenses?day=${date}`)}
                      data={daily}
                      monthDays={f.pace.monthDays}
                      days={f.isCurrentMonth ? f.pace.elapsedDays : f.pace.monthDays}
                      /* A handful of spending days does not need a tall chart
                         to say so; the floor drops rather than the canvas
                         standing mostly empty. */
                      height={f.cadence.spendDays <= 5 ? 64 : 104}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                    <Mini label="Days spent" value={String(f.cadence.spendDays)} />
                    <Mini label="Quiet days" value={String(f.cadence.quietDays)} />
                    <Mini label="Longest quiet run" value={`${f.cadence.longestQuietRun}d`} />
                  </div>
                </>
              ) : (
                <EmptyState compact title="Nothing logged this month" />
              )}
            </div>
          </div>
        )}

        {active === 'trends' && f && (
          <div className="p-4 sm:p-5">
            <h3 className="text-[15px] font-semibold mb-1">Heating up, cooling down</h3>
            <p className="muted text-[12px] mb-4">
              This month against the average of the three before it. Right of the line is more than usual.
            </p>
            <ul className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-3">
              {f.momentum.slice(0, 7).map((m) => {
                const max = Math.max(...f.momentum.map((x) => Math.abs(x.deltaMinor)), 1);
                return (
                  <li key={m.categoryId}>
                    <button
                      className="w-full text-left group"
                      onClick={() => openCategory(m.categoryId)}
                    >
                      <div className="flex items-center gap-2.5">
                        <CategoryIcon icon={m.icon} color={m.color} size={22} />
                        <span className="text-[13px] font-medium truncate flex-1">{m.name}</span>
                        {m.isNew ? (
                          <span className="micro" style={{ color: 'var(--hi)' }}>
                            new
                          </span>
                        ) : (
                          <Delta pct={m.deltaPct} />
                        )}
                        <span
                          className="num text-[12px] font-semibold w-20 text-right"
                          style={{ color: m.deltaMinor > 0 ? 'var(--rule-red)' : 'var(--credit)' }}
                        >
                          {m.deltaMinor > 0 ? '+' : '−'}
                          {formatINR(Math.abs(m.deltaMinor))}
                        </span>
                      </div>
                      <div className="mt-1.5">
                        <DeltaBar value={m.deltaMinor} max={max} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {active === 'sizes' && f && (
          <div className="grid grid-cols-1 lg:grid-cols-2">
            <div className="p-4 sm:p-5 min-w-0">
              <div className="grid grid-cols-2 gap-5">
                <div>
                  <p className="label mb-1.5">Typical entry</p>
                  <Money minor={f.tickets.medianMinor} className="text-2xl font-semibold" />
                  <p className="muted text-[11px] mt-1">the middle of {f.tickets.count} entries</p>
                </div>
                <div>
                  <p className="label mb-1.5">Largest single</p>
                  <Money minor={f.tickets.largest?.amountMinor ?? 0} className="text-2xl font-semibold" />
                  {f.tickets.largest && (
                    <p className="muted text-[11px] mt-1 truncate">
                      {f.tickets.largest.categoryName} · {dayLabel(f.tickets.largest.date)}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                <div className="flex items-baseline justify-between gap-3 mb-2">
                  <span className="label mb-0">
                    Under {formatINR(f.tickets.smallThresholdMinor)}
                  </span>
                  <span className="num text-[13px] font-semibold">
                    {formatINR(f.tickets.smallTotalMinor)}
                  </span>
                </div>
                <ShareBar
                  share={f.pace.spentMinor > 0 ? f.tickets.smallTotalMinor / f.pace.spentMinor : 0}
                  color="var(--hi)"
                  height={6}
                />
                <p className="muted text-[12px] mt-2.5 leading-relaxed">
                  <span className="num">{f.tickets.smallCount}</span> of{' '}
                  <span className="num">{f.tickets.count}</span> entries, and{' '}
                  <span className="num">
                    {f.pace.spentMinor > 0
                      ? Math.round((f.tickets.smallTotalMinor / f.pace.spentMinor) * 100)
                      : 0}
                    %
                  </span>{' '}
                  of the money.
                </p>
              </div>
            </div>

            <div
              className="p-4 sm:p-5 min-w-0 border-t lg:border-t-0 lg:border-l"
              style={{ borderColor: 'var(--border)' }}
            >
              <h3 className="text-[15px] font-semibold mb-1">Things you bought more than once</h3>
              <p className="muted text-[12px] mb-3">Matched on the note, ignoring case.</p>
              {f.repeats.length ? (
                <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
                  {f.repeats.map((r) => (
                    <li key={r.label} className="flex items-baseline justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="text-[13px] font-medium capitalize block truncate">{r.label}</span>
                        <span className="micro">
                          {r.categoryName} · ×{r.count}
                        </span>
                      </span>
                      <Money minor={r.totalMinor} className="text-[13px] font-semibold shrink-0" />
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No repeats this month" hint="Notes that appear twice or more show up here." />
              )}
            </div>
          </div>
        )}
        </div>
      </Card>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      {/* Two lines reserved whether needed or not — "Longest quiet run" wraps
          on a phone, and its figure should not drop below its neighbours'. */}
      <p className="label mb-1 leading-[1.35] min-h-[1.85rem]">{label}</p>
      <p className="num text-lg font-semibold">{value}</p>
    </div>
  );
}

/**
 * The one sentence the weekday chart is actually for — and, above the bars,
 * the same fact as a headline so the chart illustrates a claim rather than
 * asking the reader to find one.
 */
function PeakWeekday({ flow, lead = false }: { flow: Flow; lead?: boolean }) {
  const active = flow.weekday.filter((w) => w.avgMinor > 0);
  if (active.length < 2) return null;
  const peak = active.reduce((a, b) => (b.avgMinor > a.avgMinor ? b : a));
  const rest = active.filter((w) => w.label !== peak.label);
  const restAvg = Math.round(rest.reduce((s, w) => s + w.avgMinor, 0) / rest.length);
  if (restAvg <= 0) return null;

  if (lead) {
    return (
      <div
        className="flex items-center justify-between gap-3 rounded-lg px-3.5 py-3 mb-4"
        style={{ background: 'var(--surface-2)' }}
      >
        <span className="min-w-0">
          <span className="text-[13.5px] font-semibold block truncate">{FULL_DAY[peak.label]} peak</span>
          <span className="num text-[12px] muted">{formatINR(peak.avgMinor)} average spend</span>
        </span>
        <span className="text-right shrink-0">
          <span className="micro block">Other days</span>
          <span className="num text-[13px] font-semibold">{formatINR(restAvg)}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
      <Insight tone={peak.avgMinor > restAvg * 1.5 ? 'warn' : undefined}>
        A {FULL_DAY[peak.label]} costs <span className="num">{formatINR(peak.avgMinor)}</span> on average, against{' '}
        <span className="num">{formatINR(restAvg)}</span> on every other day.
      </Insight>
    </div>
  );
}

const FULL_DAY: Record<string, string> = {
  Sun: 'Sunday',
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
};

function CategoryDrilldown({
  category,
  start,
  end,
  personIds,
  onClose,
}: {
  category: CategoryStat | null;
  start: string;
  end: string;
  personIds: string[];
  onClose: () => void;
}) {
  const { openAdd } = useShell();
  const { data, isLoading } = useSWR<ExpenseList>(
    category
      ? `/api/expenses${qs({ start, end, categoryIds: [category.categoryId], personIds, limit: 200 })}`
      : null,
  );

  return (
    <Modal open={!!category} onClose={onClose} title={category ? category.name : ''} wide>
      {category && (
        <>
          <div className="mb-5">
            <Money minor={category.totalMinor} className="text-3xl font-semibold" />
            <p className="muted text-[13px] mt-1">
              {category.count} {category.count === 1 ? 'transaction' : 'transactions'} ·{' '}
              {Math.round(category.share * 100)}% of the month
            </p>
          </div>
          {isLoading ? (
            <ListSkeleton rows={5} />
          ) : data?.items.length ? (
            <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
              {data.items.map((e: Expense) => (
                <button
                  key={e.id}
                  onClick={() => {
                    onClose();
                    openAdd(e);
                  }}
                  className="w-full flex items-center gap-3 py-2.5 text-left"
                >
                  <span className="num muted text-[11px] w-14 shrink-0">{dayLabel(e.expenseDate)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="text-[13px] block truncate">
                      {e.note || e.people.map((p) => p.name).join(', ') || 'No note'}
                    </span>
                    {e.note && e.people.length > 0 && (
                      <span className="micro">{e.people.map((p) => p.name).join(', ')}</span>
                    )}
                  </span>
                  <Money minor={e.amountMinor} className="text-[13px] font-semibold shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState title="No transactions" />
          )}
        </>
      )}
    </Modal>
  );
}

/**
 * Every budgeted category against its limit, with the pace marker showing
 * where an even burn would put you today.
 *
 * Hidden entirely when nothing has a budget — an empty budgets section on a
 * page this long is just another thing to scroll past.
 */
/**
 * A budget bar that reacts when spending pushes it over a line — while you
 * are looking, never on load.
 *
 * Crossing 90% makes the bar flinch once. Crossing 100% draws a hairline crack
 * across it; from then on the crack is simply there, drawn, for as long as the
 * category is over — including on a fresh load, where it appears without
 * being drawn. Under reduced motion there is no flinch and the crack is
 * never drawn in, only shown.
 */
const STRAIN_MARKS = [0.9, 1] as const;
function StrainBar({
  share,
  from,
  to,
  grow,
  scope,
  ready,
  children,
}: {
  share: number;
  from: string;
  to: string;
  grow: string;
  /** Month and category: another month is another bar, not a change. */
  scope: string;
  ready: boolean;
  children?: React.ReactNode;
}) {
  const ok = useMotionOk();
  const hit = useCrossing(share, STRAIN_MARKS, ready, scope);
  // The flinch belongs to 90%; crossing 100% is the crack's moment.
  const flinch = ok && hit?.marks.includes(0.9) ? { 'data-flinch': hit.id % 2 ? 'a' : 'b' } : {};
  // Drawn in only when this crossing is what put it over.
  const drawCrack = ok && !!hit?.marks.includes(1);

  return (
    <div className="relative mt-3" {...flinch}>
      <div className="h-2 rounded-full overflow-hidden w-full relative" style={{ background: 'var(--surface-3, var(--bg))' }}>
        <div
          className={`h-full rounded-full ${grow}`}
          style={{
            width: `${Math.min(100, Math.max(share * 100, share > 0 ? 2 : 0))}%`,
            background: `linear-gradient(90deg, ${from}, ${to})`,
            boxShadow: `0 0 12px -2px color-mix(in oklab, ${to} 55%, transparent)`,
          }}
        />
        {share > 1 && (
          /* A hairline fracture across the full bar near its end, in the
             page's own ground colour so it reads as a gap in the fill. */
          <svg
            aria-hidden
            className="absolute top-0 h-full pointer-events-none"
            style={{ left: 'calc(76% - 5px)', width: 10 }}
            viewBox="0 0 10 8"
          >
            <path
              key={drawCrack ? hit!.id : 'still'}
              className={drawCrack ? 'crack-draw' : undefined}
              pathLength={1}
              d="M6 -0.5 L3.5 2.2 L6.2 4.1 L3.8 6 L5 8.5"
              fill="none"
              stroke="var(--bg)"
              strokeWidth="1.2"
              strokeLinejoin="miter"
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
      {children}
    </div>
  );
}

function BudgetSection({ month }: { month: string }) {
  const { openCategory } = useInspector();
  const save = useSaveCategory();
  const grow = useGrowClass(true);
  /* Arriving on #budgets: the section only exists once its data has loaded,
     after the browser has already tried and failed to scroll to it. */
  const scrolled = useRef(false);
  const cats = useSWR<{ items: Category[] }>('/api/categories');
  const stats = useSWR<{ items: CategoryStat[] }>(`/api/analytics/categories?month=${month}`);

  const statById = new Map((stats.data?.items ?? []).map((c) => [c.categoryId, c]));
  const budgeted = (cats.data?.items ?? [])
    .filter((c) => c.kind === 'expense' && c.monthlyBudgetMinor)
    .map((c) => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      color: c.color,
      spentMinor: statById.get(c.id)?.totalMinor ?? 0,
      count: statById.get(c.id)?.count ?? 0,
      budgetMinor: c.monthlyBudgetMinor ?? 0,
    }))
    .sort((a, b) => b.spentMinor / b.budgetMinor - a.spentMinor / a.budgetMinor);

  /* The card acknowledges a limit you just changed, or spending that moved it. */
  const settled = !!stats.data && !stats.isValidating && !cats.isValidating;
  const budgetPulse = usePulseOnChange(
    budgeted.map((c) => [c.id, c.budgetMinor, c.spentMinor]),
    month,
    settled,
  );

  useEffect(() => {
    if (scrolled.current || !budgeted.length || window.location.hash !== '#budgets') return;
    scrolled.current = true;
    document.getElementById('budgets')?.scrollIntoView({ block: 'start' });
  });

  if (!budgeted.length) return null;

  const totalBudget = budgeted.reduce((s, c) => s + c.budgetMinor, 0);
  const totalSpent = budgeted.reduce((s, c) => s + c.spentMinor, 0);
  const over = totalSpent > totalBudget;

  /* Where an even burn would have you today, so a bar can be read as ahead or
     behind rather than merely full. */
  const today = todayISO();
  const isCurrent = month === today.slice(0, 7);
  const { start, end } = monthRange(month);
  const pace = isCurrent
    ? Math.min(1, (Number(today.slice(8, 10)) - Number(start.slice(8, 10)) + 1) / Number(end.slice(8, 10)))
    : 1;

  return (
    <div id="budgets" className="scroll-mt-24">
      <SectionHead
        label={
          over ? (
            <span className="inline-flex items-center gap-2">
              Budgets
              <span className="badge badge-up">Over by {formatINR(totalSpent - totalBudget)}</span>
            </span>
          ) : (
            'Budgets'
          )
        }
        action={
          <Link href="/settings" className="micro micro-link" style={{ color: 'var(--accent)' }}>
            Set limits
          </Link>
        }
      />
      <Card className={`glow-card ${over ? 'bloom-danger' : 'bloom-quiet'}`} {...budgetPulse}>
        <div className="relative flex items-baseline justify-between gap-3 mb-2.5">
          <CountMoney minor={totalSpent} className="text-2xl font-semibold" />
          <span className="num text-[13px] muted">of {formatINR(totalBudget)}</span>
        </div>
        <ShareBar
          share={totalBudget > 0 ? totalSpent / totalBudget : 0}
          color={over ? 'var(--rule-red)' : 'var(--brass)'}
          height={6}
        />
        <p className="muted text-[12px] mt-2.5">
          Across {budgeted.length} budgeted {budgeted.length === 1 ? 'category' : 'categories'}
          {over
            ? ` — over by ${formatINR(totalSpent - totalBudget)}`
            : ` — ${formatINR(totalBudget - totalSpent)} left`}
          {totalBudget > 0 && ` · ${Math.round((totalSpent / totalBudget) * 100)}% utilised`}.
        </p>

        <ul className="mt-5 space-y-3">
          {budgeted.map((c) => {
            const share = c.budgetMinor > 0 ? c.spentMinor / c.budgetMinor : 0;
            const isOver = c.spentMinor > c.budgetMinor;
            const aheadOfPace = !isOver && share > pace + 0.05;
            /* Over-budget bars run red, ahead-of-pace amber, safe green — a
               gradient each, so the bar itself carries the verdict before the
               caption does. */
            const from = isOver
              ? 'color-mix(in oklab, var(--rule-red) 45%, var(--surface-2))'
              : aheadOfPace
                ? 'color-mix(in oklab, var(--hi) 45%, var(--surface-2))'
                : 'color-mix(in oklab, var(--credit) 45%, var(--surface-2))';
            const to = isOver ? 'var(--rule-red)' : aheadOfPace ? 'var(--hi)' : 'var(--credit)';

            return (
              <li key={c.id}>
                {/* Each budget is its own card, as the reference draws them —
                    eight rows in one divided list read as a table, and a
                    table is not something you scan for a problem. */}
                {/* A pressable div, not a button: the budget figure inside
                    is itself editable, and a field cannot sit in a button. */}
                <div
                  role="button"
                  tabIndex={0}
                  className="w-full text-left rounded-xl p-3.5 transition-colors cursor-pointer"
                  style={{ background: 'var(--surface-2)' }}
                  onClick={() => openCategory(c.id)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      openCategory(c.id);
                    }
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-start gap-2.5 min-w-0">
                      <CategoryIcon icon={c.icon} color={c.color} size={30} />
                      <span className="min-w-0">
                        <span className="text-[13.5px] font-semibold block truncate">{c.name}</span>
                        <span className="muted text-[11px] block truncate">
                          {c.count} {c.count === 1 ? 'entry' : 'entries'} this month
                        </span>
                      </span>
                    </span>

                    <span className="text-right shrink-0">
                      <span className="block">
                        <span
                          className="num text-[14px] font-semibold"
                          style={{ color: isOver ? 'var(--rule-red)' : undefined }}
                        >
                          {formatINR(c.spentMinor)}
                        </span>
                        <span className="num text-[12px] muted">
                          {' / '}
                          <InlineEdit
                            kind="money"
                            clearable
                            label={`${c.name} monthly budget`}
                            value={c.budgetMinor / 100}
                            onSave={(v) => save(c.id, { monthlyBudget: v as number | null })}
                          >
                            {formatINR(c.budgetMinor)}
                          </InlineEdit>
                        </span>
                      </span>
                      <span
                        className="text-[11px]"
                        style={{ color: isOver ? 'var(--rule-red)' : 'var(--credit)' }}
                      >
                        {isOver
                          ? `Over by ${formatINR(c.spentMinor - c.budgetMinor)}`
                          : `${formatINR(c.budgetMinor - c.spentMinor)} left`}
                      </span>
                    </span>
                  </div>

                  <StrainBar
                    share={share}
                    from={from}
                    to={to}
                    grow={grow}
                    scope={`${month}:${c.id}`}
                    ready={settled}
                  >
                    {/* Where an even burn would put you today. A bar at 60% on
                        the 10th is a different story from the same bar on the
                        28th, and only the marker tells them apart. */}
                    {isCurrent && (
                      <span
                        aria-hidden
                        className="absolute top-[-2px] bottom-[-2px] w-px"
                        style={{ left: `${pace * 100}%`, background: 'var(--text)', opacity: 0.55 }}
                      />
                    )}
                  </StrainBar>

                  <div className="flex items-baseline justify-between gap-3 mt-2">
                    <span className="text-[11px] muted truncate">
                      {isOver
                        ? 'Limit already reached'
                        : aheadOfPace
                          ? 'Ahead of an even burn for this point in the month'
                          : isCurrent
                            ? `${Math.round(pace * 100)}% of the month elapsed`
                            : 'Within the limit'}
                    </span>
                    <span
                      className="num text-[11px] font-semibold shrink-0"
                      style={{ color: isOver ? 'var(--rule-red)' : 'var(--text-muted)' }}
                    >
                      {Math.round(share * 100)}% of planned
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

/**
 * A day picked on the curve: what it came to, and the entries behind it. Sits under the
 * chart, so the line and its explanation are read together.
 */
function DayPanel({ date, points, onClose }: { date: string; points: FlowPoint[]; onClose: () => void }) {
  const { data } = useSWR<{ items: Transaction[] }>(`/api/transactions${qs({ start: date, end: date, limit: 30 })}`);
  const i = points.findIndex((p) => p.date === date);
  const soFar = i >= 0 ? points[i].thisMinor : 0;
  const thatDay = i >= 0 ? soFar - (points[i - 1]?.thisMinor ?? 0) : 0;
  /* What the curve counts: spending only — not lending, not money put into investments. */
  const items = (data?.items ?? []).filter((t) => t.kind === 'expense' && t.category?.kind !== 'investment');

  return (
    <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">{dayLabel(date)}</p>
          <p className="muted text-[12.5px] mt-0.5">
            <span className="num font-semibold" style={{ color: 'var(--text)' }}>
              {formatINR(thatDay)}
            </span>{' '}
            that day · <span className="num">{formatINR(soFar)}</span> so far
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link href={`/expenses?day=${date}`} className="micro micro-link" style={{ color: 'var(--accent)' }}>
            Open day
          </Link>
          <button type="button" className="micro" onClick={onClose} aria-label="Close the day">
            Close ×
          </button>
        </div>
      </div>
      {!data ? (
        <ListSkeleton rows={2} />
      ) : items.length ? (
        <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
          {items.map((t) => (
            <li key={`${t.kind}-${t.id}`} className="flex items-center gap-3 py-2.5">
              {t.category && <CategoryIcon icon={t.category.icon} color={t.category.color} size={30} />}
              <span className="min-w-0 flex-1">
                <span className="text-[13px] block truncate">{t.note || t.category?.name || 'Entry'}</span>
                {(t.note || t.people.length > 0) && (
                  <span className="micro normal-case block truncate">
                    {[t.note ? t.category?.name : null, t.people.map((p) => p.name).join(', ') || null].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
              <Money minor={t.amountMinor} className="text-[13px] font-semibold shrink-0" />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted text-[13px] py-2">Nothing spent on this day.</p>
      )}
    </div>
  );
}
