'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/client';
import { formatINR } from '@/lib/money';
import type { Transaction } from '@/lib/transactions';
import { CategoryIcon, PersonMark } from './icons';
import { useInspector } from './inspector';
import { useShell } from './app-shell';
import { Logo } from './logo';
import { useReducedMotion, useTween } from './motion';

/*
 * THE LEDGER DECK
 * ---------------
 * The pieces of the redesigned transactions page that are about touch and
 * feel rather than data: a month card you can pull, a row you can swipe, and
 * the round action buttons under the card. The page owns the data; nothing
 * here fetches except opening an expense to edit it.
 */

/** A short tick on devices that have a motor. Silent everywhere else. */
function tick(ms = 8) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
}

/** Resistance: moves freely at first, then stiffens toward `max`. */
function band(d: number, max: number) {
  return Math.sign(d) * max * (1 - Math.exp(-Math.abs(d) / max));
}

/* ------------------------------------------------------------------ */
/* The card                                                           */
/* ------------------------------------------------------------------ */

const SWIPE_AT = 80;
const PULL_AT = 64;

/**
 * A card you can hold. Drag sideways to step a month; drag down and let go to
 * refresh. It resists the drag, glows when you have gone far enough that
 * letting go will do something, and springs home either way. On a mouse it
 * tilts toward the pointer with a moving glint.
 */
export function PullCard({
  children,
  canNext,
  onPrev,
  onNext,
  onRefresh,
  refreshing,
  face: faceClass = 'deck-face',
}: {
  children: ReactNode;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onRefresh: () => Promise<void> | void;
  refreshing?: boolean;
  /** The face's class: the metal card by default, or the Income page's payslip. */
  face?: string;
}) {
  const reduced = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const st = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null; dx: number; dy: number; armed: boolean } | null>(null);
  const [sweep, setSweep] = useState(false);

  const move = (dx: number, dy: number, spring: boolean) => {
    const el = drag.current;
    if (!el) return;
    el.style.transition = spring ? 'transform 560ms cubic-bezier(0.34, 1.56, 0.64, 1)' : 'none';
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${reduced ? 0 : dx / 30}deg)`;
  };

  const progress = (v: number) => wrap.current?.style.setProperty('--pull', String(v));

  function down(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    st.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, dx: 0, dy: 0, armed: false };
  }

  function moveEv(e: React.PointerEvent) {
    const s = st.current;
    if (!s || s.id !== e.pointerId) {
      tilt(e);
      return;
    }
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.hypot(dx, dy) < 6) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      face.current?.style.setProperty('--rx', '0deg');
      face.current?.style.setProperty('--ry', '0deg');
    }
    s.dx = s.axis === 'x' ? dx : 0;
    s.dy = s.axis === 'y' ? dy : 0;

    const x = band(s.dx, 150);
    const y = s.dy > 0 ? band(s.dy, 100) : band(s.dy, 18);
    move(x, y, false);

    const armed = s.axis === 'x' ? Math.abs(s.dx) > SWIPE_AT && (s.dx > 0 || canNext) : s.dy > PULL_AT;
    if (armed !== s.armed) {
      s.armed = armed;
      face.current?.toggleAttribute('data-armed', armed);
      if (armed) tick(10);
    }
    progress(s.axis === 'y' ? Math.min(1, Math.max(0, s.dy / PULL_AT)) : 0);
  }

  function up(e: React.PointerEvent) {
    const s = st.current;
    if (!s || s.id !== e.pointerId) return;
    st.current = null;
    face.current?.removeAttribute('data-armed');
    progress(0);
    move(0, 0, true);
    if (s.axis === 'x' && Math.abs(s.dx) > SWIPE_AT) {
      if (s.dx > 0) {
        document.documentElement.dataset.monthDir = 'back';
        onPrev();
      } else if (canNext) {
        document.documentElement.dataset.monthDir = 'fwd';
        onNext();
      }
    } else if (s.axis === 'y' && s.dy > PULL_AT) {
      void refresh();
    }
  }

  async function refresh() {
    setSweep(true);
    tick(14);
    await onRefresh();
    window.setTimeout(() => setSweep(false), 900);
  }

  /* Mouse only: lean toward the pointer, and let a glint follow it. */
  function tilt(e: React.PointerEvent) {
    if (e.pointerType !== 'mouse' || reduced || !face.current) return;
    const r = face.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    face.current.style.setProperty('--ry', `${((px - 0.5) * 7).toFixed(2)}deg`);
    face.current.style.setProperty('--rx', `${((0.5 - py) * 7).toFixed(2)}deg`);
    face.current.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    face.current.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  }

  function leave() {
    face.current?.style.setProperty('--rx', '0deg');
    face.current?.style.setProperty('--ry', '0deg');
  }

  return (
    <div ref={wrap} className="relative" style={{ ['--pull' as string]: 0 }}>
      {/* Waits behind the card, uncovered as it is pulled down. */}
      <div
        className="absolute inset-x-0 top-0 flex items-center justify-center gap-2 pointer-events-none"
        style={{ opacity: 'var(--pull)', transform: 'translateY(calc(var(--pull) * 6px - 6px))' }}
        aria-hidden
      >
        <span className="micro" style={{ color: 'var(--accent)' }}>
          {refreshing ? 'Refreshing…' : 'Release to refresh'}
        </span>
      </div>

      <div
        ref={drag}
        className="deck-drop relative"
        style={{ touchAction: 'none', cursor: 'grab' }}
        onPointerDown={down}
        onPointerMove={moveEv}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={leave}
      >
        <div ref={face} className={faceClass} data-sweep={sweep || undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}


/**
 * The card itself: brushed gunmetal, an engraved frame and fine-line
 * guilloche, the mark, a chip and the contactless symbol. Where a number
 * would be embossed, the month's spending is.
 */
export function DebitCard({
  name,
  caption,
  spentMinor,
  detail,
  stepper,
  onAmountClick,
}: {
  name: string;
  caption: string;
  spentMinor: number;
  detail: ReactNode;
  stepper: ReactNode;
  onAmountClick: () => void;
}) {
  return (
    <>
      <span className="deck-guilloche" aria-hidden />
      <span className="deck-frame" aria-hidden />

      <div className="relative z-[2] flex h-full flex-col justify-between">
        <div className="flex items-start justify-between">
          <Logo height={20} onDark />
          {stepper}
        </div>

        <div className="flex items-center gap-3">
          <Chip />
          <Contactless />
        </div>

        <div>
          <p className="deck-micro">{caption}</p>
          <button
            type="button"
            onClick={onAmountClick}
            aria-label="Show only spending"
            className="deck-engrave block text-left text-[34px] sm:text-[38px] font-semibold tracking-tight leading-[1.05]"
          >
            <HeroAmount minor={spentMinor} />
          </button>
        </div>

        <div className="flex items-end justify-between gap-3">
          <span className="deck-engrave-sm text-[12.5px] font-medium uppercase tracking-[0.18em] truncate">{name}</span>
          <span className="text-[11.5px] shrink-0" style={{ color: 'rgba(230,232,234,0.6)' }}>
            {detail}
          </span>
        </div>
      </div>
    </>
  );
}

function Chip() {
  return (
    <svg width="46" height="35" viewBox="0 0 46 35" aria-hidden>
      <defs>
        <linearGradient id="chipg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e9ecef" />
          <stop offset="0.5" stopColor="#aeb4ba" />
          <stop offset="1" stopColor="#d8dce0" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="45" height="34" rx="6" fill="url(#chipg)" stroke="rgba(0,0,0,0.45)" />
      <g fill="none" stroke="rgba(0,0,0,0.42)" strokeWidth="1">
        <path d="M0.5 12h14M0.5 23h14M31.5 12h14M31.5 23h14M15 0.5v34M31 0.5v34" />
        <rect x="15" y="9" width="16" height="17" rx="3.5" />
      </g>
    </svg>
  );
}

function Contactless() {
  return (
    <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden fill="none" stroke="rgba(230,232,234,0.75)" strokeWidth="1.8" strokeLinecap="round">
      <path d="M4 8.5c2.2 2.8 2.2 6.2 0 9" />
      <path d="M9 5.5c3.6 4.4 3.6 10.6 0 15" />
      <path d="M14 2.5c5 6 5 15 0 21" />
    </svg>
  );
}

/** A figure with its decimals dimmed, counting to its new value. */
export function HeroAmount({ minor }: { minor: number }) {
  const shown = useTween(minor);
  const [whole, frac = '00'] = formatINR(shown, { decimals: true }).split('.');
  return (
    <span className="num inline-flex items-baseline" data-zero={minor === 0}>
      <span>{whole}</span>
      <span style={{ opacity: 0.38 }}>.{frac}</span>
    </span>
  );
}

/** A small figure on the card face. */
export function CardStat({
  label,
  minor,
  tone,
  onClick,
  active,
  href,
}: {
  label: string;
  minor: number;
  tone?: string;
  onClick?: () => void;
  active?: boolean;
  href?: string;
}) {
  const shown = useTween(minor);
  const body = (
    <>
      <span className="micro">{label}</span>
      <span className="num text-[15px] font-semibold mt-0.5" style={{ color: minor && tone ? tone : undefined, opacity: minor ? 1 : 0.4 }}>
        {formatINR(shown, { compact: true })}
      </span>
    </>
  );
  const cls = 'deck-stat';
  return href ? (
    <a href={href} className={cls}>
      {body}
    </a>
  ) : (
    <button type="button" className={cls} data-active={active || undefined} onClick={onClick}>
      {body}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Round actions                                                      */
/* ------------------------------------------------------------------ */

export function RoundAction({
  label,
  onClick,
  children,
  primary,
  badge,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  primary?: boolean;
  badge?: number;
}) {
  return (
    <button type="button" onClick={onClick} className="round-action group" data-primary={primary || undefined}>
      <span className="round-action-disc">
        {children}
        {!!badge && <span className="round-action-badge num">{badge}</span>}
      </span>
      <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
        {label}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* The row                                                            */
/* ------------------------------------------------------------------ */

/**
 * One row of the ledger. Every row behaves the same: tap it. A single entry
 * opens its edit sheet (which also holds Delete); a folded group opens the list
 * of its entries to pick one from. Amounts are right-aligned in one column.
 */
export function LedgerRow({
  tx,
  amountMinor,
  count = 1,
  index,
  dayText,
  onOpen,
  onEdit,
}: {
  tx: Transaction;
  amountMinor?: number;
  count?: number;
  index: number;
  /** "Today" or "Tue, 8 Dec 2026" — printed small under the amount. */
  dayText?: string;
  onOpen?: () => void;
  onEdit?: () => void;
}) {
  const { openPerson } = useInspector();
  const { openAdd } = useShell();

  const clustered = count > 1;
  const shown = amountMinor ?? tx.amountMinor;
  const incoming = tx.category?.kind === 'income' || tx.kind === 'borrowed';
  const investing = tx.category?.kind === 'investment';
  const title = tx.note || tx.category?.name || (tx.kind === 'lent' ? 'Money given' : 'Money received');
  const sub = [
    tx.category && title !== tx.category.name ? tx.category.name : null,
    investing ? 'Invested' : null,
    tx.kind === 'lent' ? 'Lent' : tx.kind === 'borrowed' ? 'Borrowed' : null,
  ].filter(Boolean) as string[];

  const sign = incoming ? '+' : investing ? '' : '−';
  const tone = incoming ? 'var(--credit)' : tx.kind === 'lent' ? 'var(--rule-red)' : undefined;

  const editExpense = async () => {
    const full = await api.get<never>(`/api/expenses/${tx.id}`);
    openAdd(full);
  };
  const edit = tx.kind === 'expense' ? editExpense : onEdit;

  function activate() {
    if (clustered) onOpen?.();
    else void edit?.();
  }

  return (
    <div className="lrow row-in" style={{ ['--i' as string]: Math.min(index, 14) }}>
      <div className="lrow-body">
        <button type="button" className="lrow-hit" onClick={activate} aria-label={clustered ? `Open ${title}` : `Edit ${title}`}>
          <span className="lrow-disc-wrap">
          <span className="lrow-disc" data-tone={incoming ? 'in' : tx.kind === 'lent' ? 'out' : undefined}>
            {tx.category ? (
              <CategoryIcon icon={tx.category.icon} color={incoming ? 'var(--credit)' : tx.category.color} size={44} image={tx.category.image} />
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                <path
                  d={tx.kind === 'borrowed' ? 'M12 5v14M6 13l6 6 6-6' : 'M12 19V5M6 11l6-6 6 6'}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
          <span className="lrow-badge" data-dir={incoming ? 'in' : 'out'} aria-hidden>
            <svg width="10" height="10" viewBox="0 0 24 24">
              <path
                d={investing ? 'M4.5 15.5l5-5 3.5 3 6-7' : incoming ? 'M17 7L7 17M7 9v8h8' : 'M7 17L17 7M9 7h8v8'}
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          </span>

          <span className="min-w-0 flex-1 text-left">
            <span className="flex items-center gap-2">
              <span className="text-[14.5px] font-semibold truncate">{title}</span>
              {clustered && (
                <span className="num text-[11px] font-semibold px-1.5 rounded-md shrink-0" style={{ background: 'var(--surface-3)', color: 'var(--text-muted)' }}>
                  ×{count}
                </span>
              )}
            </span>
            {(sub.length > 0 || tx.people.length > 0) && (
              <span className="flex items-center gap-1.5 mt-0.5 text-[12.5px] min-w-0" style={{ color: 'var(--text-muted)' }}>
                {tx.people.length > 0 && (
                  <span className="inline-flex items-center shrink-0 -space-x-1.5">
                    {tx.people.slice(0, 3).map((p) => (
                      <span
                        key={p.id}
                        role="button"
                        tabIndex={0}
                        title={p.name}
                        aria-label={p.name}
                        className="rounded-full"
                        style={{ boxShadow: '0 0 0 2px var(--surface)' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          openPerson(p.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            openPerson(p.id);
                          }
                        }}
                      >
                        <PersonMark name={p.name} color={p.color} size={20} image={p.image} />
                      </span>
                    ))}
                    {tx.people.length > 3 && (
                      <span className="num text-[10px] font-semibold pl-2.5">+{tx.people.length - 3}</span>
                    )}
                  </span>
                )}
                {tx.people.length > 0 && sub.length > 0 && <span aria-hidden>·</span>}
                <span className="truncate">{sub.join(' · ')}</span>
              </span>
            )}
          </span>

          <span className="shrink-0 text-right flex flex-col items-end gap-0.5">
            <span className="num text-[14.5px] font-semibold" style={{ color: tone }}>
              {sign}
              {formatINR(shown)}
            </span>
            {dayText && (
              <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {dayText.replace(/^\w{3}, /, '').replace(/,? 20\d\d$/, '')}
              </span>
            )}
          </span>
        </button>
      </div>
    </div>
  );
}
