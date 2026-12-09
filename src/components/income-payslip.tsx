'use client';

import { useEffect, useRef, useState } from 'react';
import { formatINR } from '@/lib/money';
import { monthLabel } from '@/lib/dates';
import type { IncomeOverview } from '@/lib/income';
import { PullCard } from './ledger-deck';
import { CountMoney } from './motion';

/*
 * THE PAYSLIP
 * -----------
 * Income is the one page in the app about money arriving, so its summary is
 * the one object people already associate with that: a payslip. Cream stock,
 * a line per source with a dotted leader to its amount, a ruled total, and a
 * stub torn off the bottom that holds the days it landed. A RECEIVED stamp
 * lands on it the first time the month has money in it.
 *
 * It is always cream — like the debit card on the Ledger it is an object, not
 * a surface, so it does not follow the theme — and it takes the same gestures
 * as the card: drag it sideways to change month, down to refresh.
 */

const MAX_LINES = 5;

export function Payslip({
  data,
  month,
  deltaPct,
  vsTypical,
  canNext,
  onPrev,
  onNext,
  onRefresh,
  refreshing,
}: {
  data: IncomeOverview;
  month: string;
  deltaPct: number | null;
  vsTypical: number | null;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onRefresh: () => Promise<void> | void;
  refreshing?: boolean;
}) {
  const lines = [...data.sources].sort((a, b) => b.monthMinor - a.monthMinor || a.name.localeCompare(b.name));
  const shown = lines.slice(0, MAX_LINES);
  const more = lines.length - shown.length;
  const received = data.monthMinor > 0;

  /* The stamp lands once per month the money is there — and again when a
     payment tips an empty month into a received one. */
  const [stampKey, setStampKey] = useState(0);
  const was = useRef(received);
  useEffect(() => {
    if (received && !was.current) setStampKey((k) => k + 1);
    was.current = received;
  }, [received]);
  useEffect(() => {
    setStampKey(0);
  }, [month]);

  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const landed = new Set(data.landedDays);

  return (
    <PullCard
      face="slip-face"
      canNext={canNext}
      onPrev={onPrev}
      onNext={onNext}
      onRefresh={onRefresh}
      refreshing={refreshing}
    >
      <div className="slip-body">
        <div className="flex items-center justify-between">
          <span className="slip-micro">Payslip</span>
          <span className="flex items-center gap-1">
            <button type="button" className="slip-nav" aria-label="Previous month" onClick={onPrev}>
              ‹
            </button>
            <span key={month} className="slip-month month-fwd">
              {monthLabel(month)}
            </span>
            <button type="button" className="slip-nav" aria-label="Next month" disabled={!canNext} onClick={onNext}>
              ›
            </button>
          </span>
        </div>

        <ul className="mt-4 space-y-2.5" aria-label={`Income by source, ${monthLabel(month)}`}>
          {shown.map((src, i) => (
            <li key={src.categoryId} className="slip-line slip-rise" style={{ ['--i' as string]: i }} data-zero={src.monthMinor === 0 || undefined}>
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: src.color }} aria-hidden />
                <span className="truncate text-[13.5px] font-medium">{src.name}</span>
              </span>
              <span className="slip-leader" aria-hidden />
              <span className="num text-[13.5px] font-semibold shrink-0">
                {src.monthMinor > 0 ? formatINR(src.monthMinor) : '—'}
              </span>
            </li>
          ))}
          {more > 0 && (
            <li className="slip-line text-[12.5px]" style={{ color: 'var(--slip-muted)' }}>
              + {more} more {more === 1 ? 'source' : 'sources'}
            </li>
          )}
        </ul>

        <div className="slip-rule" aria-hidden />

        <div className="relative">
          <p className="slip-micro">Total received</p>
          <p className="text-[38px] font-semibold tracking-tight leading-[1.05] mt-0.5">
            <CountMoney minor={data.monthMinor} />
          </p>
          <p className="text-[12.5px] mt-1.5 flex items-center gap-2 flex-wrap" style={{ color: 'var(--slip-muted)' }}>
            {deltaPct != null &&
              (Math.round(deltaPct) === 0 ? (
                <span className="slip-chip" data-flat>
                  → flat
                </span>
              ) : (
                <span className="slip-chip" data-down={deltaPct < 0 || undefined}>
                  {deltaPct >= 0 ? '↑' : '↓'}
                  {Math.abs(Math.round(deltaPct))}%
                </span>
              ))}
            {vsTypical == null ? (
              'First month on record'
            ) : vsTypical === 0 ? (
              'A typical month'
            ) : (
              <span>
                <span className="num">{Math.abs(vsTypical)}%</span> {vsTypical > 0 ? 'above' : 'below'} typical{' '}
                <span className="num">{formatINR(data.typicalMinor)}</span>
              </span>
            )}
          </p>

          {received && (
            <span key={stampKey} className="slip-stamp" aria-hidden>
              Received
            </span>
          )}
        </div>
      </div>

      {/* The stub: torn off along the notches. */}
      <div className="slip-stub">
        <p className="slip-micro mb-2">Landed on</p>
        <div className="flex flex-wrap gap-[3px]">
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
            <span
              key={d}
              title={landed.has(d) ? `Income on the ${d}` : undefined}
              className="w-[7px] h-[7px] rounded-full"
              style={{ background: landed.has(d) ? 'var(--slip-green)' : 'var(--slip-dot)' }}
            />
          ))}
        </div>
      </div>
    </PullCard>
  );
}
