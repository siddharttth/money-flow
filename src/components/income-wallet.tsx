'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { qs } from '@/lib/client';
import { dayLabel, fullDayLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { IncomeOverview } from '@/lib/income';
import type { Transaction } from '@/lib/transactions';
import { CategoryIcon } from './icons';
import { CountMoney } from './motion';
import { Sparkline } from './graph';

type Source = IncomeOverview['sources'][number];
type Payment = { id: string; amountMinor: number; date: string; note: string | null };

/*
 * THE WALLET
 * ----------
 * Each source is a card of its own colour — Salary, rollover, whatever pays
 * you — carried in a row you can swipe. The face says what the source gave this
 * month and how that compares with what it usually gives; turn it over and it
 * lists every payment, each one tappable to correct. "+ Received" lives on the
 * face, because adding this month's pay is the thing you came to do.
 */
export function SourceWallet({
  sources,
  onReceive,
  onEditPayment,
  onEditSource,
  onDetails,
  onAdd,
}: {
  sources: Source[];
  onReceive: (s: Source) => void;
  onEditPayment: (s: Source, p: Payment) => void;
  onEditSource: (s: Source) => void;
  onDetails: (s: Source) => void;
  onAdd: () => void;
}) {
  return (
    <div className="wallet scroll-x" role="list">
      {sources.map((s, i) => (
        <WalletCard
          key={s.categoryId}
          src={s}
          index={i}
          onReceive={() => onReceive(s)}
          onEditPayment={(p) => onEditPayment(s, p)}
          onEditSource={() => onEditSource(s)}
          onDetails={() => onDetails(s)}
        />
      ))}
      {/* The last card in the wallet is the empty slot — it also keeps the row
          from stopping short with a blank stretch beside it. */}
      <button type="button" className="wc wc-add" role="listitem" onClick={onAdd} style={{ ['--i' as string]: sources.length }}>
        <span className="wc-add-disc">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
        </span>
        <span className="text-[14px] font-semibold mt-3">New source</span>
        <span className="text-[12px] muted mt-0.5">Freelance, rent, a side gig</span>
      </button>
    </div>
  );
}

function WalletCard({
  src,
  index,
  onReceive,
  onEditPayment,
  onEditSource,
  onDetails,
}: {
  src: Source;
  index: number;
  onReceive: () => void;
  onEditPayment: (p: Payment) => void;
  onEditSource: () => void;
  onDetails: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [all, setAll] = useState(false);

  /* Only fetched once the card has been turned over. */
  const { data } = useSWR<{ items: Transaction[] }>(
    flipped ? `/api/transactions${qs({ categoryIds: [src.categoryId], limit: 36 })}` : null,
  );
  const items = data?.items ?? [];
  const shown = all ? items : items.slice(0, 5);

  /* This month against what the source usually gives. */
  const base = src.typicalMinor || src.monthMinor;
  const progress = base > 0 ? src.monthMinor / base : 0;
  const pct = Math.round(progress * 100);

  const tint = src.color;

  return (
    <div
      className="wc row-in"
      role="listitem"
      style={{ ['--tint' as string]: tint, ['--i' as string]: index }}
      data-flipped={flipped || undefined}
    >
      <div className="wc-in">
        {/* FRONT */}
        <div
          className="wc-face wc-front"
          role="button"
          tabIndex={flipped ? -1 : 0}
          aria-label={`${src.name}, ${formatINR(src.monthMinor)} this month. Turn over to see payments.`}
          onClick={() => setFlipped(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setFlipped(true);
            }
          }}
        >
          <div className="flex items-center gap-3">
            <CategoryIcon icon={src.icon} color={tint} size={38} />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold truncate">{src.name}</p>
              <p className="wc-sub truncate">
                {src.typicalDay != null ? `lands around the ${ordinal(src.typicalDay)}` : src.lastDate ? `last on ${dayLabel(src.lastDate)}` : 'nothing yet'}
              </p>
            </div>
            <Ring pct={progress} label={base > 0 ? `${pct}%` : '—'} />
          </div>

          <div className="mt-4">
            <p className="wc-micro">This month</p>
            <p className="text-[30px] font-semibold tracking-tight leading-[1.05] mt-0.5">
              <CountMoney minor={src.monthMinor} style={src.monthMinor > 0 ? { color: 'var(--hi)' } : { opacity: 0.45 }} />
            </p>
            <p className="wc-sub mt-1">{src.typicalMinor > 0 ? `usually ${formatINR(src.typicalMinor)}` : 'no usual figure yet'}</p>
          </div>

          <div className="flex items-end gap-3 mt-auto pt-3">
            <div className="flex-1 min-w-0 h-8 overflow-hidden">
              {src.paymentCount >= 2 && <Sparkline values={src.series.map((s) => s.totalMinor)} tone={tint} width={120} />}
            </div>
            <button
              type="button"
              className={src.monthMinor > 0 ? 'wc-pill' : 'wc-pill wc-pill-primary'}
              onClick={(e) => {
                e.stopPropagation();
                onReceive();
              }}
            >
              + Received
            </button>
          </div>
        </div>

        {/* BACK */}
        <div
          className="wc-face wc-back"
          aria-hidden={!flipped}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('button, a, input')) setFlipped(false);
          }}
        >
          <div className="flex items-center gap-2">
            <p className="text-[14px] font-semibold truncate flex-1">{src.name} · payments</p>
            <button type="button" className="wc-pill" onClick={() => setFlipped(false)} tabIndex={flipped ? 0 : -1}>
              Done
            </button>
          </div>

          <div className="wc-list" tabIndex={flipped ? 0 : -1}>
            {!data ? (
              <p className="wc-sub py-3">Loading…</p>
            ) : items.length === 0 ? (
              <p className="wc-sub py-3">Nothing received under {src.name} yet.</p>
            ) : (
              <ul>
                {shown.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="wc-pay"
                      tabIndex={flipped ? 0 : -1}
                      onClick={() => onEditPayment({ id: t.id, amountMinor: t.amountMinor, date: t.date, note: t.note })}
                      aria-label={`Edit payment of ${formatINR(t.amountMinor)} on ${fullDayLabel(t.date)}`}
                    >
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block text-[12.5px] font-medium">{fullDayLabel(t.date)}</span>
                        {t.note && <span className="block text-[11.5px] wc-sub truncate">{t.note}</span>}
                      </span>
                      <span className="num text-[13px] font-semibold" style={{ color: 'var(--credit)' }}>
                        +{formatINR(t.amountMinor)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap pt-2">
            {items.length > 5 && (
              <button type="button" className="wc-tag" tabIndex={flipped ? 0 : -1} onClick={() => setAll((v) => !v)}>
                {all ? 'Less' : `All ${items.length}`}
              </button>
            )}
            <button type="button" className="wc-tag" tabIndex={flipped ? 0 : -1} onClick={onReceive}>
              + Add
            </button>
            <span className="flex-1" />
            <button type="button" className="wc-tag" tabIndex={flipped ? 0 : -1} onClick={onEditSource}>
              Rename
            </button>
            <button type="button" className="wc-tag" tabIndex={flipped ? 0 : -1} onClick={onDetails}>
              Details
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A ring that fills to how this month compares with usual; past full, it glows. */
function Ring({ pct, label }: { pct: number; label: string }) {
  const filled = Math.min(1, Math.max(0, pct));
  return (
    <span className="wc-ring" data-over={pct > 1.001 || undefined} aria-hidden>
      <svg width="46" height="46" viewBox="0 0 46 46">
        <circle cx="23" cy="23" r="19" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="4" />
        <circle
          className="wc-ring-fill"
          cx="23"
          cy="23"
          r="19"
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - filled}
          transform="rotate(-90 23 23)"
        />
      </svg>
      <span className="num wc-ring-label">{label}</span>
    </span>
  );
}

function ordinal(n: number): string {
  const s = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
  return `${n}${s}`;
}
