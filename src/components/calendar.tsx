'use client';

import { useState } from 'react';
import { todayISO } from '@/lib/dates';

/*
 * The browser's own date popup cannot be themed — its colours, fonts and
 * shape belong to the browser. So the add flow draws its own month grid.
 * Weeks start on Monday, matching the weeks the rest of the app adds up.
 */

const pad = (n: number) => String(n).padStart(2, '0');
export const toISO = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** A date a number of days away, computed in UTC so no timezone can nudge it. */
export function isoAddDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function Calendar({ value, onPick }: { value: string; onPick: (iso: string) => void }) {
  const [vy, vm] = value.split('-').map(Number);
  const [view, setView] = useState({ y: vy, m: vm - 1 });
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const today = todayISO();

  const first = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const count = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];

  function step(delta: number) {
    setDir(delta > 0 ? 'fwd' : 'back');
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  }

  return (
    <div className="qa-cal" role="dialog" aria-label="Choose a date">
      <div className="flex items-center justify-between mb-3">
        <button type="button" className="deck-nav qa-cal-nav" onClick={() => step(-1)} aria-label="Previous month">
          ‹
        </button>
        <span key={`${view.y}-${view.m}`} className={`text-[14px] font-semibold ${dir === 'fwd' ? 'qa-in-fwd' : 'qa-in-back'}`}>
          {MONTHS[view.m]} {view.y}
        </span>
        <button type="button" className="deck-nav qa-cal-nav" onClick={() => step(1)} aria-label="Next month">
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center">
        {DOW.map((d, i) => (
          <span key={i} className="micro" style={{ fontSize: 10.5 }}>
            {d}
          </span>
        ))}
      </div>

      <div key={`${view.y}-${view.m}-grid`} className={`grid grid-cols-7 gap-y-1 mt-1 ${dir === 'fwd' ? 'qa-in-fwd' : 'qa-in-back'}`}>
        {cells.map((d, i) => {
          if (d === null) return <span key={`b${i}`} />;
          const iso = toISO(view.y, view.m, d);
          return (
            <button
              key={iso}
              type="button"
              className="qa-day num"
              data-selected={iso === value || undefined}
              data-today={iso === today || undefined}
              onClick={() => onPick(iso)}
              aria-label={iso}
              aria-pressed={iso === value}
            >
              {d}
            </button>
          );
        })}
      </div>
    </div>
  );
}
