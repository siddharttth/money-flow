'use client';

import { useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { currentMonth, monthLabel, shiftMonth, todayISO } from '@/lib/dates';
import { findFamilies } from '@/lib/income-groups';
import { formatINR } from '@/lib/money';
import type { IncomeOverview } from '@/lib/income';
import {
  Card,
  EmptyState,
  ErrorState,
  ListSkeleton,
  PageHeader,
  SectionHead,
  StatStrip,
} from '@/components/ui';
import { IncomeChart } from '@/components/income-chart';
import { Payslip } from '@/components/income-payslip';
import { SourceWallet } from '@/components/income-wallet';
import { IncomeSourceModal, type SourceRef } from '@/components/income-source-modal';
import { IncomePaymentSheet, type PaymentTarget } from '@/components/income-payment-sheet';
import { CombineIncomeModal } from '@/components/income-combine-modal';
import { useShell } from '@/components/app-shell';
import { useInspector } from '@/components/inspector';
import { useFreshKeys, usePulseOnChange } from '@/components/motion';

/**
 * Everything about money arriving.
 *
 * This lived inside Settings, which is why it took three attempts to make
 * findable: a configuration screen is where you go once, and income is
 * something you record every month. Given a page, it can answer the questions
 * a settings row never could — what is normal, when does it land, and how much
 * does it move.
 */
export default function IncomePage() {
  const [month, setMonth] = useState(currentMonth());
  const [adding, setAdding] = useState(false);
  const [editingSource, setEditingSource] = useState<SourceRef | null>(null);
  const [payment, setPayment] = useState<PaymentTarget | null>(null);
  const [combine, setCombine] = useState<{ base: string; members: CombineGroupMember[] } | null>(null);
  const { toast } = useShell();
  const { openCategory } = useInspector();
  const { mutate } = useSWRConfig();

  const { data, error, isValidating } = useSWR<IncomeOverview>(`/api/income?month=${month}`);

  /*
   * Motion for what you change (motion.tsx), before any early return so the
   * hooks always run: the hero acknowledges a payment you just recorded, and
   * the source it landed in washes once. Within one month only — stepping
   * the picker changes every figure and none of that is news.
   */
  const heroPulse = usePulseOnChange(data?.monthMinor, month, !!data && !isValidating);
  const freshSources = useFreshKeys(
    (data?.sources ?? []).map((src) => `${src.categoryId}:${src.monthMinor}`),
    !!data && !isValidating,
    month,
  );
  const monthName = monthLabel(month).split(' ')[0];

  /* The day a payment is most likely to be dated: today in the current month,
     otherwise the day this source usually lands, inside the month being viewed. */
  const defaultDateFor = (typicalDay: number | null) => {
    if (month === currentMonth()) return todayISO();
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${month}-${String(Math.min(typicalDay ?? 1, last)).padStart(2, '0')}`;
  };
  const record = (src: IncomeOverview['sources'][number], tx?: PaymentTarget['payment']) =>
    setPayment({
      source: { id: src.categoryId, name: src.name, icon: src.icon, color: src.color },
      payment: tx,
      suggestMinor: src.typicalMinor || undefined,
      defaultDate: defaultDateFor(src.typicalDay),
    });
  const families = findFamilies((data?.sources ?? []).map((x) => ({ id: x.categoryId, name: x.name })));
  const refresh = () => mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });

  if (error) return <ErrorState message={error.message} />;

  const deltaPct =
    data && data.previousMonthMinor > 0
      ? ((data.monthMinor - data.previousMonthMinor) / data.previousMonthMinor) * 100
      : null;

  /* Against the median rather than the last figure — one good month should not
     reset what "normal" means. */
  const vsTypical =
    data && data.typicalMinor > 0 ? Math.round(((data.monthMinor - data.typicalMinor) / data.typicalMinor) * 100) : null;

  /* The most recent month in the series with exactly this total. */
  const series = data?.series ?? [];
  const monthOf = (minor: number) =>
    minor > 0 ? [...series].reverse().find((d) => d.totalMinor === minor)?.month : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Income"
        title={monthLabel(month)}
      />

      {!data ? (
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      ) : data.sources.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing comes in yet"
            hint="Add a source — Salary, Freelance, whatever pays you — then log each payment under it. Without one the app can say what leaves and never what you keep."
            action={
              <button className="btn btn-primary" onClick={() => setAdding(true)}>
                Add an income source
              </button>
            }
          />
        </Card>
      ) : (
        <>
          {/* THE PAYSLIP, and beside it the shape of the year. */}
          <div className="grid gap-6 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)] lg:items-stretch xl:gap-8">
            <div className="flex flex-col gap-5 min-w-0">
            <Payslip
              data={data}
              month={month}
              deltaPct={deltaPct}
              vsTypical={vsTypical}
              canNext={month < currentMonth()}
              onPrev={() => setMonth(shiftMonth(month, -1))}
              onNext={() => setMonth(shiftMonth(month, 1))}
              onRefresh={async () => {
                await refresh();
                toast('Up to date');
              }}
              refreshing={isValidating}
            />

            <SteadyCard data={data} />
            </div>

            <div className="flex flex-col gap-5 min-w-0">
              <Card className="!p-5 sm:!p-6 flex flex-col lg:flex-1" {...heroPulse}>
                {data.activeMonths >= 2 ? (
                  <>
                    <p className="label">Month by month</p>
                    <IncomeChart data={data} month={month} onPick={setMonth} fill />
                  </>
                ) : (
                  <EmptyState
                    title="Not enough history to chart"
                    hint="Two months of income draws the first comparison."
                  />
                )}
              </Card>

          <StatStrip
            items={[
              { label: 'Typical month', minor: data.typicalMinor, sub: `median of ${data.activeMonths}` },
              {
                label: 'Best month',
                minor: data.highMinor,
                tone: 'var(--credit)',
                /* Which month it was, found in the series already on screen. */
                onClick: monthOf(data.highMinor) ? () => setMonth(monthOf(data.highMinor)!) : undefined,
              },
              {
                label: 'Leanest month',
                minor: data.lowMinor,
                onClick: monthOf(data.lowMinor) ? () => setMonth(monthOf(data.lowMinor)!) : undefined,
              },
              { label: 'Lifetime', minor: data.lifetimeMinor },
            ]}
          />

            </div>
          </div>

          {/* The same income filed once a month under a new name. */}
          {families.length > 0 && (
            <div className="space-y-3">
              {families.map((f) => (
                <div key={f.base} className="well px-4 py-3.5 flex items-center gap-3 flex-wrap">
                  <p className="text-[13px] leading-snug flex-1 min-w-[14rem]">
                    <strong className="capitalize">{f.base}</strong> is filed under {f.members.length} separate sources (
                    {f.members.map((m) => m.name).join(', ')}). Combine them into one, then just add each month&apos;s
                    payment to it.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary shrink-0"
                    onClick={() =>
                      setCombine({
                        base: f.base,
                        members: f.members.map((m) => {
                          const src = data.sources.find((x) => x.categoryId === m.id)!;
                          return {
                            id: m.id,
                            name: m.name,
                            icon: src.icon,
                            color: src.color,
                            paymentCount: src.paymentCount,
                            lifetimeMinor: src.lifetimeMinor,
                          };
                        }),
                      })
                    }
                  >
                    Combine
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <SectionHead label="Where it comes from" />
            <SourceWallet
              sources={data.sources}
              onReceive={(src) => record(src)}
              onEditPayment={(src, tx) => record(src, tx)}
              onEditSource={(src) =>
                setEditingSource({ id: src.categoryId, name: src.name, icon: src.icon, color: src.color })
              }
              onDetails={(src) => openCategory(src.categoryId)}
              onAdd={() => setAdding(true)}
            />
            <p className="muted text-[12px] mt-1 leading-relaxed max-w-2xl">
              Tap a card to turn it over and see its payments. <strong>+ Received</strong> adds this month&apos;s pay under
              it — a month that pays differently just gets a different figure. This is what feeds{' '}
              <strong>Left in hand</strong> on your dashboard.
            </p>
          </div>
        </>
      )}

      <IncomeSourceModal
        open={adding || !!editingSource}
        source={editingSource}
        existing={(data?.sources ?? []).map((x) => ({ id: x.categoryId, name: x.name }))}
        onRecordUnder={(twin) => {
          const src = data?.sources.find((x) => x.categoryId === twin.id);
          setAdding(false);
          if (src) record(src);
        }}
        onClose={() => {
          setAdding(false);
          setEditingSource(null);
        }}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setAdding(false);
          setEditingSource(null);
        }}
      />

      <IncomePaymentSheet
        target={payment}
        onClose={() => setPayment(null)}
        onDone={async (msg) => {
          await refresh();
          if (msg) toast(msg);
          setPayment(null);
        }}
      />

      <CombineIncomeModal
        group={combine}
        onClose={() => setCombine(null)}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setCombine(null);
        }}
      />
    </div>
  );
}

type CombineGroupMember = {
  id: string;
  name: string;
  icon: string;
  color: string;
  paymentCount: number;
  lifetimeMinor: number;
};

/**
 * HOW STEADY IS IT.
 *
 * The single most useful sentence this app can say to anyone whose income is
 * lumpy, given a card of its own so the left column is as tall as the chart
 * beside it. The range bar draws the same thing: leanest month to best, with
 * the typical month marked.
 */
function SteadyCard({ data }: { data: IncomeOverview }) {
  const enough = data.activeMonths >= 3 && data.spreadMinor > 0;
  const lumpy = enough && data.spreadMinor > data.typicalMinor * 0.35;
  const span = Math.max(1, data.highMinor - data.lowMinor);
  const at = (minor: number) => `${Math.min(100, Math.max(0, ((minor - data.lowMinor) / span) * 100))}%`;
  const tone = !enough ? 'var(--text-muted)' : lumpy ? 'var(--rule-red)' : 'var(--credit)';

  return (
    <Card className="!p-5 flex flex-col justify-center lg:flex-1 min-h-[9.5rem]">
      <p className="label mb-2" style={{ color: tone }}>
        {!enough ? 'How steady is it' : lumpy ? 'Uneven income' : 'Steady income'}
      </p>
      <p className="text-[13.5px] leading-relaxed">
        {!enough ? (
          <span className="muted">Three months of income and this starts to say how much it moves, and what to plan against.</span>
        ) : lumpy ? (
          <>
            It swings by <span className="num font-semibold">{formatINR(data.spreadMinor)}</span> between your best and
            leanest month. Budget against <strong className="num">{formatINR(data.typicalMinor)}</strong> — your median
            — rather than your last figure.
          </>
        ) : (
          <>
            Only <span className="num font-semibold">{formatINR(data.spreadMinor)}</span> between your best and leanest
            month. Planning against <span className="num font-semibold">{formatINR(data.typicalMinor)}</span> is safe.
          </>
        )}
      </p>

      {enough && (
        <div className="mt-4">
          <div className="relative h-2 rounded-full" style={{ background: 'var(--surface-3)' }} aria-hidden>
            <span
              className="absolute inset-y-0 left-0 right-0 rounded-full"
              style={{ background: `linear-gradient(90deg, var(--rule-red), ${tone === 'var(--credit)' ? 'var(--credit)' : 'var(--accent)'})`, opacity: 0.55 }}
            />
            <span
              className="absolute top-1/2 w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ left: at(data.typicalMinor), background: 'var(--text)', border: '2px solid var(--surface)' }}
            />
          </div>
          <div className="flex justify-between mt-1.5 text-[11.5px] muted num">
            <span>{formatINR(data.lowMinor, { compact: true })} leanest</span>
            <span>typical {formatINR(data.typicalMinor, { compact: true })}</span>
            <span>best {formatINR(data.highMinor, { compact: true })}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
