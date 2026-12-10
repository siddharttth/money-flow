'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSWRConfig } from 'swr';
import { api } from '@/lib/client';
import { targetLabel, todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { MonthlyPlan, Sweep } from '@/lib/plan';
import type { Fund } from '@/lib/funds';
import { Card, Money } from './ui';
import { ShareBar } from './graph';
import { CategoryIcon, NavIcon } from './icons';
import { Collapse, CountMoney, InlineEdit, useCrossing, useGrowClass, useMotionOk, usePulseOnChange, useTween } from './motion';
import { useToast } from './toast';

function PlanLine({
  label,
  minor,
  sign,
  strong,
  tone,
  href,
}: {
  label: string;
  minor: number;
  sign?: '+' | '−';
  strong?: boolean;
  tone?: 'good' | 'bad';
  /** The screen that owns the figure; the whole row opens it. */
  href?: string;
}) {
  const row = (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={`text-[12.5px] ${strong ? 'font-semibold' : ''}`} style={{ color: strong ? 'var(--text)' : 'var(--text-muted)' }}>
        {label}
      </dt>
      <dd
        className={`num text-[13px] ${strong ? 'font-semibold' : ''}`}
        style={{ color: tone === 'bad' ? 'var(--rule-red)' : tone === 'good' ? 'var(--credit)' : undefined }}
      >
        {/* An explicit sign wins; failing that, a negative total still has to
            show one. A "In hand" row reading ₹2,233 when it means −₹2,233 is
            the same bug this card exists to stop telling. */}
        {sign === '−' || (!sign && minor < 0) ? '−' : ''}
        {formatINR(Math.abs(minor))}
      </dd>
    </div>
  );
  return href ? (
    <Link href={href} className="row block -mx-2 px-2 py-0.5 rounded">
      {row}
    </Link>
  ) : (
    row
  );
}

/* ------------------------------------------------------------------ *
 * The underspend sweep
 * ------------------------------------------------------------------ */

/**
 * Last month cost less. Here is the difference, ready to become something.
 *
 * Spending less is invisible — nothing arrives, no total goes up, and by the
 * 5th it is indistinguishable from an ordinary month. One tap turns it into a
 * contribution, which is the difference between a virtue and a bike.
 */
export function SweepCard({ sweep, funds }: { sweep: Sweep; funds: Fund[] }) {
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const open = funds.filter((f) => !f.isComplete);
  const [target, setTarget] = useState(open[0]?.categoryId ?? '');
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(`mf-sweep-${sweep.month}`) === 'done';
    } catch {
      return false;
    }
  });

  if (dismissed || sweep.savedMinor <= 0 || !open.length) return null;

  function close() {
    try {
      localStorage.setItem(`mf-sweep-${sweep.month}`, 'done');
    } catch {
      /* private mode — the card comes back, which is survivable */
    }
    setDismissed(true);
  }

  async function sweepIt() {
    setBusy(true);
    try {
      await api.post('/api/expenses', {
        amount: sweep.savedMinor / 100,
        categoryId: target,
        expenseDate: todayISO(),
        note: `Swept from ${monthName(sweep.month)}`,
        personIds: [],
      });
      await mutate((k) => typeof k === 'string' && k.startsWith('/api/'));
      close();
      toast(`${formatINR(sweep.savedMinor)} moved to your fund`);
    } catch {
      toast('Could not move it', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      className="!p-5"
      style={{ borderColor: 'color-mix(in oklab, var(--credit) 40%, var(--border))' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="label mb-1.5" style={{ color: 'var(--credit)' }}>
            You underspent
          </p>
          <div className="flex items-baseline gap-2">
            <Money minor={sweep.savedMinor} className="text-3xl font-semibold" style={{ color: 'var(--credit)' }} />
            <span className="muted text-[13px]">less than {monthName(sweep.previousMonth)}</span>
          </div>
          <p className="muted text-[12px] mt-2 leading-relaxed max-w-md">
            It will quietly disappear into next month unless you move it somewhere.
          </p>
        </div>
        <button className="tag shrink-0" onClick={close}>
          Not now
        </button>
      </div>

      {open.length > 1 && (
        <div className="scroll-x flex gap-2 mt-4 -mx-1 px-1 pb-1">
          {open.map((f) => (
            <button
              key={f.categoryId}
              className="chip shrink-0"
              data-selected={target === f.categoryId}
              onClick={() => setTarget(f.categoryId)}
            >
              <CategoryIcon icon={f.icon} color={f.color} size={16} />
              {f.name}
            </button>
          ))}
        </div>
      )}

      <button className="btn btn-primary w-full sm:w-auto mt-4" onClick={sweepIt} disabled={busy || !target}>
        {busy ? 'Moving…' : `Move it to ${open.find((f) => f.categoryId === target)?.name ?? 'a goal'}`}
      </button>
    </Card>
  );
}

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
}

/* ------------------------------------------------------------------ *
 * A fund
 * ------------------------------------------------------------------ */

/**
 * Progress is a status; pace is feedback. A bar at 44% lets someone feel fine
 * about a goal they will miss by a year, so the pace line is not optional
 * decoration — it is the point of the card.
 */
const MILESTONES = [0.25, 0.5, 0.75, 1] as const;
const MILESTONE_LINES: Record<number, string> = {
  0.25: 'A quarter of the way',
  0.5: 'Halfway there',
  0.75: 'Three quarters there',
  1: 'Goal reached',
};

export function FundCard({
  fund,
  onAdd,
  month = '',
  settled = true,
}: {
  fund: Fund;
  onAdd?: () => void;
  /** The month the card is shown under, and whether its data has arrived for
      it — so stepping the month picker is not mistaken for a contribution. */
  month?: string;
  settled?: boolean;
}) {
  const ahead = (fund.paceDeltaMinor ?? 0) >= 0;
  const save = useSaveCategory();
  /* The card acknowledges a contribution landing or a target you changed. */
  const pulse = usePulseOnChange([fund.savedMinor, fund.targetMinor, fund.targetDate], month, settled);

  /*
   * A contribution that carries the goal past a quarter, a half, three
   * quarters or the whole way: a burst off the end of the bar and a line
   * saying which, for this goal only, and only as it happens — a page that
   * opens on a goal at 60% has nothing to celebrate that it did not already
   * know. Reduced motion keeps the line and drops the burst.
   */
  const ok = useMotionOk();
  const milestone = useCrossing(fund.progress, MILESTONES, settled, month);
  const reached = milestone ? Math.max(...milestone.marks) : null;
  const [caption, setCaption] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    if (!milestone || reached == null) return;
    setCaption({ text: MILESTONE_LINES[reached], id: milestone.id });
    const t = setTimeout(() => setCaption(null), 2200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one caption per crossing
  }, [milestone?.id]);
  const stampNow = ok && reached === 1;

  /*
   * Laid out by the card's own width, not the screen's. One goal gets the
   * full row, and a narrow stack of figures a thousand pixels wide is mostly
   * air — so past 42rem the card turns into two columns: the goal and its
   * progress on the left, what it asks for and where it is heading on the
   * right. The same card in a three-up grid stays stacked.
   */
  return (
    /* A small bloom in the goal's own colour — the card glows in the colour of
       what it is about, and a finished goal in the colour of money kept. */
    <Card
      className="@container glow-card bloom-sm"
      style={{ '--bloom': fund.isComplete ? 'var(--credit)' : fund.color } as React.CSSProperties}
      {...pulse}
    >
      <div className="relative @2xl:grid @2xl:grid-cols-2 @2xl:gap-8 @2xl:items-start">
        <div>
          <div className="flex items-start gap-3">
            <CategoryIcon icon={fund.icon} color={fund.color} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-[15px] font-semibold truncate">{fund.name}</h3>
                {/* The finish seal — a real state, so it is there on every load;
                    it only presses in on the save that finished the goal. */}
                {fund.isComplete && (
                  <span
                    key={stampNow ? milestone!.id : 'seal'}
                    className={`finish-seal shrink-0 ${stampNow ? 'stamp-in' : ''}`}
                    aria-label="Goal reached"
                  >
                    ✓ Goal reached
                  </span>
                )}
              </div>
              <p className="muted text-[12px] mt-0.5">
                <CountMoney minor={fund.savedMinor} /> of{' '}
                {/* The target and the date are one field each — editable where
                    they are printed. The date cannot go into the past, and
                    clearing it leaves a goal with no deadline. */}
                <InlineEdit
                  kind="money"
                  label={`${fund.name} target`}
                  value={fund.targetMinor / 100}
                  onSave={(v) => save(fund.categoryId, { target: v as number })}
                  className="num"
                >
                  {formatINR(fund.targetMinor)}
                </InlineEdit>
                {' · '}
                <InlineEdit
                  kind="date"
                  clearable
                  min={todayISO()}
                  label={`${fund.name} target date`}
                  value={fund.targetDate}
                  onSave={(v) => save(fund.categoryId, { targetDate: (v as string | null) ?? null })}
                >
                  {fund.targetDate ? `by ${targetLabel(fund.targetDate)}` : 'add a date'}
                </InlineEdit>
              </p>
            </div>
          </div>

          <div className="mt-4">
            <div className="relative">
              <ShareBar share={fund.progress} color={fund.isComplete ? 'var(--credit)' : fund.color} height={8} spring />
              {ok && milestone && (
                <span
                  key={milestone.id}
                  aria-hidden
                  className="burst absolute top-1/2 w-5 h-5 rounded-full pointer-events-none"
                  style={{
                    left: `${Math.min(100, fund.progress * 100)}%`,
                    border: `2px solid ${fund.isComplete ? 'var(--credit)' : fund.color}`,
                    boxShadow: `0 0 14px ${fund.isComplete ? 'var(--credit)' : fund.color}`,
                  }}
                />
              )}
            </div>
            <div className="flex items-baseline justify-between gap-3 mt-2">
              <span className="num text-[12px] font-semibold">
                {Math.round(fund.progress * 100)}%
                {caption && (
                  <span
                    key={caption.id}
                    role="status"
                    className="milestone-caption ml-2 font-semibold"
                    style={{ color: 'var(--accent)' }}
                  >
                    {caption.text}
                  </span>
                )}
              </span>
              {!fund.isComplete && (
                <span className="num text-[12px] muted">{formatINR(fund.remainingMinor)} to go</span>
              )}
            </div>
          </div>
        </div>

        <div className="@2xl:border-l @2xl:pl-8" style={{ borderColor: 'var(--border)' }}>
          {!fund.isComplete && (
            <div
              className="grid grid-cols-2 gap-4 mt-5 pt-4 border-t @2xl:mt-0 @2xl:pt-0 @2xl:border-t-0"
              style={{ borderColor: 'var(--border)' }}
            >
              <div>
                <p className="label mb-1">Needs a month</p>
                <Money minor={fund.requiredPerMonthMinor ?? 0} className="text-[15px] font-semibold" />
                {fund.monthsLeft != null && (
                  <p className="muted text-[11px] mt-0.5">
                    {fund.monthsLeft} {fund.monthsLeft === 1 ? 'month' : 'months'} left
                  </p>
                )}
              </div>
              <div>
                <p className="label mb-1">Pace</p>
                {fund.paceDeltaMinor == null ? (
                  <p className="text-[15px] font-semibold muted">No date set</p>
                ) : !fund.paceConfident ? (
                  /* One deposit last week is not a pace. Saying so is better than
                     a confident "₹6,857 ahead of plan" built out of nothing. */
                  <>
                    <p className="text-[15px] font-semibold muted">Just started</p>
                    <p className="muted text-[11px] mt-0.5">pace after a few weeks</p>
                  </>
                ) : (
                  <>
                    <p
                      className="num text-[15px] font-semibold"
                      style={{ color: ahead ? 'var(--credit)' : 'var(--rule-red)' }}
                    >
                      {ahead ? '+' : '−'}
                      {formatINR(Math.abs(fund.paceDeltaMinor))}
                    </p>
                    <p className="muted text-[11px] mt-0.5">{ahead ? 'ahead of plan' : 'behind plan'}</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Computed since this feature shipped and never once rendered. It is
              the honest counterweight to the plan: what the plan asks for, and
              where the money is actually heading. */}
          {fund.projectedDate && !fund.isComplete && (
            <p className="muted text-[12px] mt-3.5 leading-relaxed">
              At the rate so far you get there around <strong>{targetLabel(fund.projectedDate)}</strong>
              {fund.targetDate && (
                <>
                  {' '}
                  — {fund.projectedDate <= fund.targetDate ? 'ahead of' : 'later than'} the{' '}
                  {targetLabel(fund.targetDate)} target.
                </>
              )}
            </p>
          )}

          {onAdd && !fund.isComplete && (
            <button className="btn btn-ghost w-full mt-4" onClick={onAdd}>
              Add to this goal
            </button>
          )}
        </div>
      </div>
    </Card>
  );
}


/* ------------------------------------------------------------------ *
 * The tally
 * ------------------------------------------------------------------ */


/* ------------------------------------------------------------------ *
 * Goals, where you will actually see them
 * ------------------------------------------------------------------ */

/**
 * Goals were real, computed correctly, and parked at the bottom of a screen
 * nobody opens daily — which made them indistinguishable from broken. A goal
 * you cannot see is not a goal; it is a row in a table.
 *
 * This is the compact form: one line per fund on the screen you actually open,
 * carrying the two things that change behaviour — how far along, and what it
 * needs each month — with the full card a tap away.
 */
export function GoalsStrip({ funds, bare = false }: { funds: Fund[]; bare?: boolean }) {
  const open = funds.filter((f) => !f.isComplete);
  const done = funds.filter((f) => f.isComplete);
  if (!funds.length) return null;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-2.5">
        <span className="label mb-0">Goals</span>
        <Link href="/investments" className="micro micro-link" style={{ color: 'var(--accent)' }}>
          All goals
        </Link>
      </div>

      <GoalsStripFrame bare={bare}>
        <ul>
          {[...open, ...done].slice(0, 4).map((f, i) => (
            <li key={f.categoryId} style={i > 0 ? { borderTop: '1px solid var(--border)' } : undefined}>
              <Link href="/investments" className={`row block py-3.5 ${bare ? 'px-4 sm:px-5' : 'px-4'}`}>
                <div className="flex items-center gap-3">
                  <CategoryIcon icon={f.icon} color={f.color} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13.5px] font-semibold truncate">{f.name}</span>
                      <span className="num text-[12px] shrink-0">
                        {formatINR(f.savedMinor)}
                        <span className="muted"> / {formatINR(f.targetMinor)}</span>
                      </span>
                    </div>

                    <div className="mt-2">
                      <ShareBar
                        share={f.progress}
                        color={f.isComplete ? 'var(--credit)' : f.color}
                        height={5}
                        spring
                      />
                    </div>

                    <div className="flex items-baseline justify-between gap-3 mt-1.5">
                      <span className="num text-[11px] muted">{Math.round(f.progress * 100)}%</span>
                      <span className="text-[11px] muted">
                        {f.isComplete ? (
                          <span style={{ color: 'var(--credit)' }}>done</span>
                        ) : f.requiredPerMonthMinor ? (
                          <>
                            <span className="num">{formatINR(f.requiredPerMonthMinor)}</span> a month
                          </>
                        ) : (
                          <>
                            <span className="num">{formatINR(f.remainingMinor)}</span> to go
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </GoalsStripFrame>
    </div>
  );
}

/** The strip's own card, or — inside a shared card — rows run edge to edge. */
function GoalsStripFrame({ bare, children }: { bare: boolean; children: ReactNode }) {
  return bare ? (
    <div className="-mx-4 sm:-mx-5">{children}</div>
  ) : (
    <Card className="!p-0 overflow-clip">{children}</Card>
  );
}

/**
 * Save one field of a category and refresh everything that reads it. A
 * budget or a target shows on several screens at once, and a stale copy on
 * any of them would contradict the one just edited.
 */
export function useSaveCategory() {
  const { mutate } = useSWRConfig();
  return async (id: string, body: { monthlyBudget?: number | null; target?: number | null; targetDate?: string | null }) => {
    await api.patch(`/api/categories/${id}`, body);
    await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
  };
}

/* ------------------------------------------------------------------ *
 * Saving, over time
 * ------------------------------------------------------------------ */

export type SavedMonthRow = {
  month: string;
  inMinor: number;
  outMinor: number;
  investedMinor: number;
  savedMinor: number;
  ratePct: number | null;
};

/**
 * One month's savings rate is the easiest number in personal finance to
 * explain away — a wedding, a flight, a bad week. Six in a column is not, and
 * the shape of the column is the actual feedback: whether the habit is
 * forming or the good month was the exception.
 *
 * Months where nothing came in are drawn as gaps rather than dropped, because
 * a missing month is information and silently skipping it would flatter the
 * average sitting underneath.
 */
export function SavingsHistory({
  rows,
  bare = false,
  recent,
}: {
  rows: SavedMonthRow[];
  /** A half of a card it shares — no card of its own. */
  bare?: boolean;
  /**
   * Show only the latest N months until asked for the rest. The list grows a
   * row a month; after two years it is a column four times the height of the
   * chart beside it. The average underneath still covers every month.
   */
  recent?: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const withIncome = rows.filter((r) => r.ratePct != null);
  if (withIncome.length === 0) return null;

  /* The earlier months slide open above the recent ones rather than
     appearing all at once; once shown they stay shown. */
  const earlier = recent ? Math.max(0, rows.length - recent) : 0;
  const hidden = showAll ? 0 : earlier;

  /*
   * POOLED, NOT AVERAGED.
   *
   * This was the unweighted mean of the monthly rates, so a ₹5,000 month at
   * 90% counted exactly as much as a ₹50,000 month at 20% — and the footer
   * then reported 55% for someone who had actually kept 26% of their money.
   * The rate of the sums, never the mean of the rates.
   */
  const pooledIn = withIncome.reduce((s, r) => s + r.inMinor, 0);
  const pooledSaved = withIncome.reduce((s, r) => s + r.savedMinor, 0);
  const avg = pooledIn > 0 ? (pooledSaved / pooledIn) * 100 : 0;

  const renderRow = (r: SavedMonthRow) => {
    const negative = r.savedMinor < 0;
    return (
      <li key={r.month}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="micro">{monthName(r.month)}</span>
          <span className="flex items-baseline gap-2.5 min-w-0">
            {r.ratePct != null && (
              <span
                className="num text-[12px] font-semibold"
                style={{ color: negative ? 'var(--rule-red)' : 'var(--credit)' }}
              >
                {negative ? '−' : ''}
                {Math.abs(Math.round(r.ratePct))}%
              </span>
            )}
            <span className="num text-[12px] muted">
              {negative && '−'}
              {formatINR(Math.abs(r.savedMinor))}
            </span>
          </span>
        </div>
        <div className="mt-1.5">
          {r.ratePct == null ? (
            /* No income logged. An empty track says "no record" where a
               0% bar would have said "you kept nothing". */
            <div
              className="h-1.5 rounded-full"
              style={{ background: 'var(--surface-2)' }}
              title="Nothing logged as income this month"
            />
          ) : (
            <ShareBar
              share={Math.max(0, Math.min(1, r.ratePct / 100))}
              color={negative ? 'var(--rule-red)' : 'var(--credit)'}
              height={6}
            />
          )}
        </div>
      </li>
    );
  };

  const body = (
    <>
      <h3 className="text-[15px] font-semibold mb-1">What you keep</h3>
      <p className="muted text-[12px] mb-4">
        Of everything that came in each month, the share that did not go back out.
      </p>

      {hidden > 0 && (
        <button type="button" className="micro micro-link mb-3" style={{ color: 'var(--accent)' }} onClick={() => setShowAll(true)}>
          Show {hidden} earlier {hidden === 1 ? 'month' : 'months'}
        </button>
      )}

      {earlier > 0 && (
        <Collapse open={showAll}>
          <ul className="space-y-3 pb-3">{rows.slice(0, earlier).map(renderRow)}</ul>
        </Collapse>
      )}

      <ul className="space-y-3">
        {rows.slice(earlier).map(renderRow)}
      </ul>

      <p className="muted text-[12px] mt-4 pt-3.5 border-t leading-relaxed" style={{ borderColor: 'var(--border)' }}>
        Averaging <strong className="num">{Math.round(avg)}%</strong> kept across{' '}
        {withIncome.length === 1 ? 'the one month' : `${withIncome.length} months`} with income logged.
      </p>
    </>
  );

  return bare ? <div>{body}</div> : <Card>{body}</Card>;
}

/* ------------------------------------------------------------------ *
 * Lifetime
 * ------------------------------------------------------------------ */

export type LifetimeTallyRow = {
  known: boolean;
  inMinor: number;
  outMinor: number;
  investedMinor: number;
  goalMinor: number;
  shareMinor: number;
  savingsMinor: number;
  months: number;
  firstMonth: string | null;
};

/**
 * Of everything earned, where it went and what is left.
 *
 * Four lifetime totals and nothing else: earned, spent, invested, and the
 * savings those three leave. The lending ledger is left out on purpose —
 * People reports what is owed either way, and mixing it in here made one
 * page answer two questions. The months are instalments of this; it does not
 * move when you change the month elsewhere.
 *
 * Rendered as a section of the Lifetime card it shares with the stat strip.
 */
export function LifetimeTotals({ data }: { data: LifetimeTallyRow }) {
  /*
   * With nothing coming in there is no figure to give. The prompt stands in
   * for it, so a fresh account still has a route to setting income up.
   */
  if (!data.known) {
    return (
      <div>
        <p className="label mb-2">Lifetime savings</p>
        <p className="text-[15px] font-semibold">Tell the app what comes in</p>
        <p className="muted text-[13px] mt-1.5 leading-relaxed max-w-lg">
          It knows what leaves and nothing about what arrives, so it cannot say what you have kept. Add an income
          source, then log each payment under <strong>Add transaction → Income</strong> — a month that pays
          differently just gets a different figure.
        </p>
        <Link href="/settings?add=income" className="btn btn-primary mt-4">
          Add an income source
        </Link>
      </div>
    );
  }

  const down = data.savingsMinor < 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,18rem)_minmax(0,28rem)] lg:justify-between gap-6 lg:gap-8 items-start">
      <div>
        <p className="label mb-2">Lifetime savings</p>
        <span
          className="num text-[2.4rem] sm:text-5xl font-semibold leading-none tracking-tight"
          style={down ? { color: 'var(--rule-red)' } : undefined}
        >
          {down && '−'}
          <CountMoney minor={Math.abs(data.savingsMinor)} />
        </span>
        <p className="muted text-[13px] mt-2.5 leading-relaxed">
          {down ? 'drawn down' : 'saved'} across {data.months} {data.months === 1 ? 'month' : 'months'}
          {data.firstMonth && <>, since {monthName(data.firstMonth)}</>}
        </p>
      </div>

      {/* The subtraction spelled out, each total opening the screen it comes from.
          No wider than it takes to read a label across to its amount. */}
      <div className="min-w-0">
        <dl className="space-y-2">
          <PlanLine label="Lifetime earned" minor={data.inMinor} sign="+" href="/income" />
          <PlanLine label="Lifetime spent" minor={data.outMinor} sign="−" href="/expenses" />
          <PlanLine label="Lifetime invested" minor={data.investedMinor} sign="−" href="/goals" />
          <div className="pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
            <PlanLine label="Lifetime savings" minor={data.savingsMinor} strong tone={down ? 'bad' : 'good'} />
          </div>
        </dl>
        {/* Two meanings of "kept" share this page; say which is which. */}
        <p className="muted text-[12px] mt-3.5 leading-relaxed">
          After spending and investing. The monthly &ldquo;kept&rdquo; figures below count investments as kept.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Every goal, together
 * ------------------------------------------------------------------ */

/**
 * The number the goals page never had.
 *
 * Individually each goal looks reasonable. Added up they can ask for more per
 * month than anyone earns, and nothing said so — you had to sum the cards in
 * your head. This is also the honest home for the "goals ask for more than the
 * month has left" message, which used to interrupt the dashboard.
 */
export function GoalsRollup({
  funds,
  compact = false,
}: {
  funds: Fund[];
  /**
   * A summary band at the top of a card it shares — every figure, the verdict
   * and the ring, at the size of a caption rather than a headline, so the
   * figure the card is about keeps the page's one large number.
   */
  compact?: boolean;
}) {
  const open = funds.filter((f) => !f.isComplete);
  const done = funds.filter((f) => f.isComplete);
  if (!funds.length) return null;

  const targetMinor = open.reduce((s, f) => s + f.targetMinor, 0);
  const savedMinor = open.reduce((s, f) => s + f.savedMinor, 0);
  const perMonthMinor = open.reduce((s, f) => s + (f.requiredPerMonthMinor ?? 0), 0);
  const behind = open.filter((f) => f.paceConfident && (f.paceDeltaMinor ?? 0) < 0).length;
  const progress = targetMinor > 0 ? savedMinor / targetMinor : 0;

  /*
   * One word for the whole plan. Behind-pace goals decide it, because a plan
   * can be 60% funded and still failing — and 3% funded and perfectly on
   * schedule, which is what a bare percentage cannot say.
   */
  const health = behind === 0 ? 'On track' : behind === open.length ? 'Off track' : 'Slipping';
  const healthTone =
    behind === 0 ? 'var(--accent)' : behind === open.length ? 'var(--rule-red)' : 'var(--hi)';

  if (compact) {
    return (
      <div className="flex items-start gap-4">
        <ProgressRing share={progress} tone={healthTone} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="label mb-0">All goals together</span>
            <span className="text-[12px] font-semibold" style={{ color: healthTone }}>
              {health}
            </span>
            {done.length > 0 && <span className="badge badge-good">{done.length} finished</span>}
          </div>
          <p className="text-[13px] mt-1 leading-relaxed">
            <CountMoney minor={savedMinor} className="font-semibold" />{' '}
            <span className="muted">saved of</span> <span className="num">{formatINR(targetMinor)}</span>{' '}
            <span className="muted">
              across {open.length} active {open.length === 1 ? 'target' : 'targets'}
            </span>
            {perMonthMinor > 0 && (
              <>
                <span className="muted"> · </span>
                <span style={{ color: 'var(--accent)' }}>
                  <span className="num font-semibold">{formatINR(perMonthMinor)}</span> a month to land them all on
                  time
                </span>
              </>
            )}
          </p>
          <div className="mt-2.5">
            <ShareBar share={progress} color="var(--accent)" height={4} />
            <div className="flex items-baseline justify-between gap-3 mt-1.5">
              <span className="num text-[11px] muted">
                {formatINR(savedMinor)} collected ({Math.round(progress * 100)}%)
              </span>
              <span className="num text-[11px] muted">
                {formatINR(Math.max(0, targetMinor - savedMinor))} remaining
              </span>
            </div>
          </div>
          {behind > 0 && (
            <p className="text-[12px] mt-2 leading-relaxed" style={{ color: 'var(--rule-red)' }}>
              {behind} {behind === 1 ? 'goal is' : 'goals are'} behind pace. Pushing a target date out is a
              decision; missing it quietly is not.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <Card className="!p-5 sm:!p-6 glow-card bloom-lg">
      <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-6 items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 mb-3">
            <span className="icon-tile icon-tile-accent !w-8 !h-8 !rounded-lg">
              <NavIcon name="target" size={17} />
            </span>
            <span className="label mb-0">All goals together</span>
            {done.length > 0 && (
              <span className="badge badge-good">{done.length} finished</span>
            )}
          </div>

          <p className="text-[15px] leading-relaxed">
            <strong className="num text-[19px]">{formatINR(savedMinor)}</strong>{' '}
            <span className="muted">saved of</span>{' '}
            <span className="num">{formatINR(targetMinor)}</span>{' '}
            <span className="muted">
              across {open.length} active {open.length === 1 ? 'target' : 'targets'}
            </span>
          </p>
          {perMonthMinor > 0 && (
            <p className="text-[13px] mt-1.5" style={{ color: 'var(--accent)' }}>
              <strong className="num">{formatINR(perMonthMinor)}</strong> a month to land them all on time
            </p>
          )}

          <div className="mt-4">
            <ShareBar share={progress} color="var(--accent)" height={6} />
            <div className="flex items-baseline justify-between gap-3 mt-2">
              <span className="num text-[11px] muted">
                {formatINR(savedMinor)} collected ({Math.round(progress * 100)}%)
              </span>
              <span className="num text-[11px] muted">
                {formatINR(Math.max(0, targetMinor - savedMinor))} remaining
              </span>
            </div>
          </div>

          {behind > 0 && (
            <p className="text-[12px] mt-3 leading-relaxed" style={{ color: 'var(--rule-red)' }}>
              {behind} {behind === 1 ? 'goal is' : 'goals are'} behind pace. Pushing a target date out is a
              decision; missing it quietly is not.
            </p>
          )}
        </div>

        {/* The plan at a glance: a verdict and the ring it is based on. */}
        <div className="flex items-center gap-4 lg:flex-col lg:items-end lg:text-right shrink-0">
          <div className="lg:order-2 lg:text-right">
            <p className="micro">Portfolio health</p>
            <p className="text-[17px] font-semibold mt-0.5" style={{ color: healthTone }}>
              {health}
            </p>
          </div>
          <ProgressRing share={progress} tone={healthTone} />
        </div>
      </div>
    </Card>
  );
}

/** A progress ring. SVG so the stroke is crisp at any size and needs no chart. */
export function ProgressRing({
  share,
  tone = 'var(--accent)',
  size = 64,
}: {
  share: number;
  tone?: string;
  size?: number;
}) {
  const stroke = 5;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, share));
  /* The ring sweeps and its figure counts when the share moves after load. */
  const ok = useMotionOk();
  const pctShown = useTween(Math.round(filled * 100));

  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * filled} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className={ok ? 'ring-sweep' : undefined}
          style={{ filter: `drop-shadow(0 0 6px color-mix(in oklab, ${tone} 60%, transparent))` }}
        />
      </svg>
      <span className="absolute num text-[13px] font-bold">{pctShown}%</span>
    </span>
  );
}

/* ------------------------------------------------------------------ *
 * The three-up metric row
 * ------------------------------------------------------------------ */

/**
 * A metric card in the Obsidian idiom: icon tile top-left, delta badge
 * top-right, label, figure, then a supporting line — and optionally a
 * stacked allocation bar underneath.
 *
 * The shape repeats across the top of Dashboard, Ledger and Goals, so it is
 * one component rather than three near-identical blocks of markup.
 */
export function MetricCard({
  icon,
  label,
  children,
  badge,
  note,
  glow = false,
  bloom,
  tone,
  footer,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  badge?: ReactNode;
  note?: ReactNode;
  /** The ambient bloom. Every card carries one; only its weight differs. */
  glow?: boolean;
  /** What the card is about, which is what colour its light should be. */
  bloom?: 'accent' | 'credit' | 'danger' | 'quiet';
  tone?: string;
  footer?: ReactNode;
}) {
  const bloomClass =
    bloom === 'credit' ? 'bloom-credit' : bloom === 'danger' ? 'bloom-danger' : bloom === 'quiet' ? 'bloom-quiet' : '';

  return (
    <Card
      className={`!p-5 flex flex-col justify-between glow-card ${bloomClass} ${glow ? 'bloom-lg' : 'bloom-sm'}`}
    >
      <div className="relative">
        <div className="flex items-start justify-between gap-3 mb-4">
          <span className={`icon-tile ${glow ? 'icon-tile-accent lit' : ''}`}>{icon}</span>
          {badge}
        </div>
        <p className="label mb-1.5">{label}</p>
        <div className="flex items-baseline gap-2 flex-wrap" style={tone ? { color: tone } : undefined}>
          {children}
        </div>
        {note && <p className="muted text-[12.5px] mt-1.5 leading-relaxed">{note}</p>}
      </div>
      {footer && <div className="relative mt-5">{footer}</div>}
    </Card>
  );
}

/** The delta pill that sits opposite a metric card's icon tile. */
export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'up' | 'down' | 'good' | 'neutral';
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/**
 * The month's allocation as one bar plus a legend — the footer of the hero
 * metric card. Same three quantities as MonthTally's bar, at a smaller size,
 * and scaled the same way so the two can never disagree.
 */
export function AllocationBar({ plan }: { plan: MonthlyPlan }) {
  const grow = useGrowClass();
  const t = plan.tally;
  const outTotal = t.outMinor + t.investedMinor;
  const scale = Math.max(t.inMinor, outTotal, 1);
  const pct = (v: number) => Math.max(0, Math.min(100, (v / scale) * 100));
  const spent = pct(t.outMinor);
  const invested = pct(t.investedMinor);
  const free = Math.max(0, 100 - spent - invested);
  const dipped = t.inHandMinor < 0;

  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="micro">Spend allocation</span>
        <span className="text-[11px] font-semibold">
          <span className="num">{formatINR(t.inMinor)}</span> <span className="muted">in</span>
        </span>
      </div>

      <div className="relative">
        <div className="flex h-2.5 rounded-full overflow-hidden gap-px" style={{ background: 'var(--surface-2)' }}>
          <span
            className={grow}
            style={{
              width: `${spent}%`,
              background: 'linear-gradient(90deg, color-mix(in oklab, var(--text-muted) 55%, var(--surface-2)), var(--text-muted))',
            }}
          />
          <span
            className={grow}
            style={{
              width: `${invested}%`,
              background: 'linear-gradient(90deg, color-mix(in oklab, var(--credit) 70%, var(--surface-2)), var(--credit))',
              boxShadow: '0 0 10px -2px color-mix(in oklab, var(--credit) 55%, transparent)',
            }}
          />
          <span
            className={grow}
            style={{
              width: `${free}%`,
              background: 'linear-gradient(90deg, var(--accent), color-mix(in oklab, var(--accent) 80%, white))',
              boxShadow: '0 0 12px -2px color-mix(in oklab, var(--accent) 60%, transparent)',
            }}
          />
        </div>

        {/* Where the money coming in ran out. Everything right of it was paid
            for out of what was already in the account — the bar is the only
            thing that can say so, and without the mark it cannot. */}
        {dipped && (
          <span
            aria-hidden
            className="absolute top-[-4px] bottom-[-4px] w-[2px] -translate-x-px rounded-full"
            style={{
              left: `${pct(t.inMinor)}%`,
              background: 'var(--rule-red)',
              transition: grow ? 'left 220ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
            }}
          />
        )}
      </div>

      {dipped && (
        <p className="micro mt-2" style={{ color: 'var(--rule-red)' }}>
          past this line, the month drew on what you already had
        </p>
      )}

      {/* Percentages AND amounts. A legend reading "Spent 74%" of an unstated
          base is half a fact. */}
      <div className="flex items-center justify-between gap-2 mt-2.5 text-[11px]">
        <Leg color="var(--text-muted)" label="Spent" pct={spent} minor={t.outMinor} />
        {t.investedMinor > 0 && (
          <Leg color="var(--credit)" label="Invested" pct={invested} minor={t.investedMinor} />
        )}
        <Leg
          color={dipped ? 'var(--rule-red)' : 'var(--accent)'}
          label={dipped ? 'From savings' : 'Free'}
          pct={free}
          minor={t.inHandMinor}
          signed
        />
      </div>
    </>
  );
}

function Leg({
  color,
  label,
  pct,
  minor,
  signed = false,
}: {
  color: string;
  label: string;
  pct: number;
  minor: number;
  signed?: boolean;
}) {
  return (
    <span className="inline-flex flex-col gap-0.5 min-w-0">
      <span className="inline-flex items-center gap-1.5 muted">
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} aria-hidden />
        {label} {Math.round(pct)}%
      </span>
      <span className="num font-semibold pl-3" style={{ color }}>
        {signed && minor < 0 && '−'}
        {formatINR(Math.abs(minor))}
      </span>
    </span>
  );
}

/**
 * The textbook savings rate, reconciled against the cash figure above it.
 *
 * `income − spending` is a legitimate number and a misleading headline, which
 * is why it lives down here qualified rather than up there alone. The redesign
 * dropped it along with the card it used to sit in; without it the hero says
 * "−₹4,912" and never explains that the month did in fact save ₹10,088 before
 * ₹15,000 went into investments.
 */
/**
 * "a" or "an" for a percentage read aloud. Eighty, eleven and eighteen all
 * start with a vowel sound; every other leading digit does not.
 */
function article(n: number): string {
  const lead = String(Math.abs(n));
  return lead.startsWith('8') || lead === '11' || lead === '18' ? 'an' : 'a';
}

export function TallyReconciliation({ plan }: { plan: MonthlyPlan }) {
  const t = plan.tally;
  if (!t.known) return null;
  const overspent = t.savedMinor < 0;
  const dipped = t.inHandMinor < 0;

  return (
    <p className="muted text-[12px] leading-relaxed">
      {t.investedMinor > 0 ? (
        <>
          Income less spending is <span className="num">{formatINR(t.savedMinor)}</span>
          {t.ratePct != null && !overspent && <> — a {Math.round(t.ratePct)}% savings rate</>}, but{' '}
          <span className="num">{formatINR(t.investedMinor)}</span> of it went into investments
          {dipped ? (
            <>
              {' '}
              — <span className="num">{formatINR(Math.abs(t.inHandMinor))}</span> more than the month produced, so the
              difference came out of money you already had.
            </>
          ) : (
            <>, which you still have — just not in cash.</>
          )}
        </>
      ) : overspent ? (
        <>
          <span className="num">{formatINR(Math.abs(t.savedMinor))}</span> more went out than came in.
        </>
      ) : (
        <>
          That is {article(Math.round(t.ratePct ?? 0))} {Math.round(t.ratePct ?? 0)}% savings rate — the share of what
          came in that is still sitting there.
        </>
      )}
    </p>
  );
}

/**
 * The goal you are closest to acting on, given a card of its own.
 *
 * The strip on the dashboard lists every goal compactly, which is right for
 * three of them and wasteful for one. Where a single goal is the whole plan,
 * the reference gives it the room: the figure, the ring, the monthly pace and
 * the one button that moves it.
 */
export function ActiveGoalCard({
  fund,
  onAdd,
  bare = false,
  editable = false,
}: {
  fund: Fund;
  onAdd: () => void;
  /** A section of a shared card: no card, no bloom of its own. */
  bare?: boolean;
  /** The target amount can be changed in place. */
  editable?: boolean;
}) {
  const behind = fund.paceConfident && (fund.paceDeltaMinor ?? 0) < 0;
  const save = useSaveCategory();
  const pulse = usePulseOnChange([fund.savedMinor, fund.targetMinor, fund.targetDate]);

  const body = (
    <div className="relative">
      <div className="flex items-center justify-between gap-3 mb-4">
        <span className="flex items-center gap-2.5 min-w-0">
          <CategoryIcon icon={fund.icon} color={fund.color} size={32} />
          <span className="micro truncate">Active goal</span>
        </span>
        <span className={`badge ${behind ? 'badge-up' : 'badge-good'}`}>
          {Math.round(fund.progress * 100)}% funded
        </span>
      </div>

      <h3 className="text-[19px] font-bold tracking-tight truncate">{fund.name}</h3>
      {fund.targetDate && (
        <p className="muted text-[12.5px] mt-0.5">by {targetLabel(fund.targetDate)}</p>
      )}

      <div className="flex items-center justify-between gap-4 mt-4">
        <div className="min-w-0">
          <p className="micro">Saved so far</p>
          <p className="mt-1">
            <CountMoney minor={fund.savedMinor} className="text-[22px] font-bold" style={{ color: 'var(--hi)' }} />
            <span className="num muted text-[12px]">
              {' / '}
              {editable ? (
                <InlineEdit
                  kind="money"
                  label={`${fund.name} target`}
                  value={fund.targetMinor / 100}
                  onSave={(v) => save(fund.categoryId, { target: v as number })}
                >
                  {formatINR(fund.targetMinor)}
                </InlineEdit>
              ) : (
                formatINR(fund.targetMinor)
              )}
            </span>
          </p>
          <p className="muted text-[12px] mt-1.5">
            {fund.requiredPerMonthMinor ? (
              <>
                <span className="num">{formatINR(fund.requiredPerMonthMinor)}</span>/mo
                {fund.monthsLeft != null && ` · ${fund.monthsLeft} months left`}
              </>
            ) : (
              'No target date set'
            )}
          </p>
        </div>
        <ProgressRing share={fund.progress} tone={behind ? 'var(--rule-red)' : 'var(--accent)'} size={58} />
      </div>

      <button className="btn btn-ghost w-full mt-4" onClick={onAdd}>
        <NavIcon name="plus" size={15} />
        Add to goal
      </button>
    </div>
  );

  return bare ? body : (
    <Card className="!p-5 glow-card bloom-lg" {...pulse}>
      {body}
    </Card>
  );
}
