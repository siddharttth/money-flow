'use client';

import { useRef, useState } from 'react';
import { CountMoney } from './motion';

/*
 * THE LIFETIME, IN CARDS
 * ----------------------
 * What came in, what went out, what went into investments and what was kept —
 * since the start, each with its share of everything earned and its average a
 * month. Dark cards with a small dip in the top edge, the way the reference
 * draws them: swipe through them on a phone, and see them all in a row on a
 * laptop, where there is the room.
 */

export type StatCard = {
  key: string;
  label: string;
  glyph: string;
  amountMinor: number;
  /** A small reading beside the figure, and how it should be coloured. */
  chip?: { text: string; tone: 'good' | 'bad' | 'quiet' };
  /** What the chip is a share of, or against. */
  note: string;
  sub: string;
};

export function StatCards({ cards, tag }: { cards: StatCard[]; tag: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let dist = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const h = c as HTMLElement;
      const d = Math.abs(h.offsetLeft + h.offsetWidth / 2 - mid);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    setAt(best);
  };
  const goTo = (i: number) => {
    const el = track.current;
    const c = el?.children[i] as HTMLElement | undefined;
    if (!el || !c) return;
    el.scrollTo({ left: c.offsetLeft + c.offsetWidth / 2 - el.clientWidth / 2, behavior: 'smooth' });
  };

  return (
    <div className="hc">
      <div ref={track} className="hc-track" onScroll={onScroll}>
        {cards.map((c) => (
          <article key={c.key} className="hc-card">
            <div className="hc-top">
              <span className="hc-ic" aria-hidden>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={c.glyph} />
                </svg>
              </span>
              <span className="hc-label">{c.label}</span>
              <span className="hc-month">{tag}</span>
            </div>
            <div className="hc-bottom">
              <div className="hc-left">
                {c.chip && (
                  <span className="hc-chip num" data-good={c.chip.tone === 'good' || undefined} data-bad={c.chip.tone === 'bad' || undefined}>
                    {c.chip.text}
                  </span>
                )}
                <span className="hc-vs">{c.note}</span>
              </div>
              <p className="hc-amt num">
                {c.amountMinor < 0 && '−'}
                <CountMoney minor={Math.abs(c.amountMinor)} />
              </p>
            </div>
            <p className="hc-sub">{c.sub}</p>
          </article>
        ))}
      </div>
      <div className="hc-dots" role="tablist" aria-label="Cards">
        {cards.map((c, i) => (
          <button key={c.key} type="button" role="tab" aria-selected={i === at} aria-label={c.label} className="hc-dot" data-on={i === at || undefined} onClick={() => goTo(i)} />
        ))}
      </div>
    </div>
  );
}
