'use client';

import { useState } from 'react';
import { formatINR } from '@/lib/money';
import { CategoryIcon } from './icons';
import { useGrowClass } from './motion';

/*
 * WHAT IT HAS ALL GONE ON
 * -----------------------
 * Lifetime spending, category by category: one strip that shows how the whole
 * is divided, then the categories ranked, each with its share, its running
 * total and what a typical entry cost. Tap one for its history.
 */

export type LifetimeCategory = {
  categoryId: string;
  name: string;
  icon: string;
  color: string;
  totalMinor: number;
  count: number;
};

const SHOWN = 8;

export function CategoryLifetime({
  items,
  onPick,
}: {
  items: LifetimeCategory[];
  onPick: (categoryId: string) => void;
}) {
  const grow = useGrowClass();
  const [all, setAll] = useState(false);
  const sorted = [...items].filter((c) => c.totalMinor > 0).sort((a, b) => b.totalMinor - a.totalMinor);
  const total = sorted.reduce((t, c) => t + c.totalMinor, 0);
  const top = sorted[0]?.totalMinor ?? 1;
  const rows = all ? sorted : sorted.slice(0, SHOWN);
  const hidden = sorted.length - rows.length;
  if (!sorted.length) return null;

  return (
    <div className="cl">
      <div className="cl-head">
        <p className="cl-total num">{formatINR(total)}</p>
        <p className="muted text-[13px]">
          spent across {sorted.length} {sorted.length === 1 ? 'category' : 'categories'}
        </p>
      </div>

      {/* the whole, divided */}
      <div className="cl-strip" role="img" aria-label="How lifetime spending divides between categories">
        {sorted.map((c) => (
          <button
            key={c.categoryId}
            type="button"
            className={`cl-seg ${grow}`}
            style={{ flexGrow: c.totalMinor, background: c.color }}
            title={`${c.name} · ${formatINR(c.totalMinor)} · ${Math.round((c.totalMinor / total) * 100)}%`}
            aria-label={`${c.name}, ${formatINR(c.totalMinor)}`}
            onClick={() => onPick(c.categoryId)}
          />
        ))}
      </div>

      <ul className="cl-list">
        {rows.map((c, i) => {
          const share = (c.totalMinor / total) * 100;
          const avg = c.count > 0 ? Math.round(c.totalMinor / c.count) : 0;
          return (
            <li key={c.categoryId}>
              <button type="button" className="cl-row" onClick={() => onPick(c.categoryId)} style={{ ['--c' as string]: c.color }}>
                <span className="cl-rank num" aria-hidden>
                  {i + 1}
                </span>
                <CategoryIcon icon={c.icon} color={c.color} size={40} />
                <span className="cl-body">
                  <span className="cl-line">
                    <span className="cl-name">{c.name}</span>
                    <span className="cl-amt num">{formatINR(c.totalMinor)}</span>
                  </span>
                  <span className="cl-bar" aria-hidden>
                    <span className={grow} style={{ width: `${Math.max(2, (c.totalMinor / top) * 100)}%` }} />
                  </span>
                  <span className="cl-meta num">
                    <span className="cl-share">{share >= 10 ? Math.round(share) : share.toFixed(1)}%</span>
                    <span className="muted">
                      {c.count} {c.count === 1 ? 'entry' : 'entries'} · avg {formatINR(avg, { compact: true })}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {(hidden > 0 || all) && sorted.length > SHOWN && (
        <button type="button" className="cl-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show ${hidden} more`}
        </button>
      )}
    </div>
  );
}
