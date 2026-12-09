'use client';

import { formatINR } from '@/lib/money';
import type { SavedMonth } from '@/lib/plan';
import { Money } from '@/components/ui';
import { useGrowClass } from '@/components/motion';

export type YearRow = [year: string, totals: { inMinor: number; outMinor: number; savedMinor: number }];

/**
 * A full calendar year each side, and nothing at all below one.
 *
 * The same gate the app uses for goal pace: a "year on year" built out of five
 * months is a sentence with no year in it. The caller checks for two years
 * before drawing anything.
 */
export function yearsOf(rows: SavedMonth[]): YearRow[] {
  const byYear = new Map<string, { inMinor: number; outMinor: number; savedMinor: number }>();
  for (const r of rows) {
    const y = r.month.slice(0, 4);
    const acc = byYear.get(y) ?? { inMinor: 0, outMinor: 0, savedMinor: 0 };
    acc.inMinor += r.inMinor;
    acc.outMinor += r.outMinor;
    acc.savedMinor += r.savedMinor;
    byYear.set(y, acc);
  }
  return [...byYear.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function YearOverYear({ years }: { years: YearRow[] }) {
  const max = Math.max(...years.map(([, v]) => Math.max(v.inMinor, v.outMinor)), 1);

  return (
    /* Capped: a year's in-and-out bar a thousand pixels long is harder to
       compare against the next year's, not easier. */
    <ul className="space-y-4 max-w-2xl">
      {years.map(([year, v]) => (
        <li key={year}>
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <span className="text-[13.5px] font-semibold num">{year}</span>
            <span className="muted text-[12px]">
              kept <Money minor={v.savedMinor} className="num font-semibold" />
            </span>
          </div>
          <div className="space-y-1">
            <YearBar label="In" minor={v.inMinor} max={max} color="var(--credit)" />
            <YearBar label="Out" minor={v.outMinor} max={max} color="var(--text-muted)" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function YearBar({ label, minor, max, color }: { label: string; minor: number; max: number; color: string }) {
  const grow = useGrowClass();
  return (
    <div className="flex items-center gap-2.5">
      <span className="micro w-6 shrink-0">{label}</span>
      <span className="flex-1 h-2 rounded-full overflow-hidden" style={{ background: 'var(--surface-2)' }}>
        <span
          className={`block h-full rounded-full ${grow}`}
          style={{ width: `${Math.max(1, (minor / max) * 100)}%`, background: color }}
        />
      </span>
      <span className="num text-[11px] muted w-20 text-right shrink-0">{formatINR(minor)}</span>
    </div>
  );
}

/** The longest run of consecutive months that ended up ahead. */
export function longestPositiveRun(rows: SavedMonth[]): number {
  let best = 0;
  let run = 0;
  for (const r of rows) {
    if (r.savedMinor > 0) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  }
  return best;
}

export function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
}
