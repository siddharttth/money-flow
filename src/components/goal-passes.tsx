'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { api, qs } from '@/lib/client';
import { fullDayLabel, targetLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { Fund } from '@/lib/funds';
import type { Transaction } from '@/lib/transactions';
import { CategoryIcon } from './icons';
import { Logo } from './logo';
import { Collapse, CountMoney } from './motion';

/*
 * GOAL WALLET
 * -----------
 * Laid out the way Samsung Wallet lays out a card:
 *
 *   – One card, big, in the middle, at the true shape of a bank card. Its
 *     neighbours sit either side, smaller and dimmed; swipe, or tap one, and
 *     the row settles on it. The last card in the row is the empty one that
 *     adds another.
 *   – Under the card, the few things you do with it as round buttons with a
 *     label beneath — Add money, Details, Remove — not a toolbar of pills.
 *   – Under those, grouped lists in rounded containers, the way One UI sets
 *     out settings: the card's numbers in one group, its deposits in another.
 *   – The stage behind the card takes on the card's own colour, so the empty
 *     sides of a wide screen are filled with it rather than left blank.
 *
 * Removing a card removes the *goal* — its target and date — and leaves the
 * deposits where they are, filed under Investments.
 */

type Status = { text: string; tone: 'good' | 'warn' | 'quiet' };
function statusOf(f: Fund): Status {
  if (f.isComplete) return { text: 'Goal reached', tone: 'good' };
  if (!f.paceConfident || f.paceDeltaMinor == null)
    return { text: f.contributionCount ? 'Just started' : 'No deposits yet', tone: 'quiet' };
  return f.paceDeltaMinor >= 0
    ? { text: `${formatINR(f.paceDeltaMinor, { compact: true })} ahead`, tone: 'good' }
    : { text: `${formatINR(-f.paceDeltaMinor, { compact: true })} behind`, tone: 'warn' };
}
const TONE = { good: 'var(--credit)', warn: 'var(--amber, #e0a458)', quiet: 'var(--text-muted)' } as const;

type Mode = 'closed' | 'stack' | 'card';

const ST = 4.2; // rem — how much of each card shows in the stack
const POCKET = 4.6; // rem — the front pocket's lip once the wallet is open
const LID = 1.1; // rem — body above the first card, shut or open
const POCKET_SHUT = 9.5; // rem — the front pocket when shut: just the mark
const PEEK = 4.7; // rem — how much of each of the two top cards shows when shut

export function GoalPasses({
  funds,
  onAdd,
  onNew,
  onWithdraw,
  onEditPayment,
  onRemove,
  onModeChange,
}: {
  funds: Fund[];
  onAdd: (goal: { id: string; name: string }) => void;
  onNew: () => void;
  onWithdraw: (goal: { id: string; name: string; savedMinor: number }) => void;
  onEditPayment: (id: string) => void;
  onRemove: (fund: Fund) => Promise<void>;
  /** Lets the page fade whatever sits beside the wallet while it is in use. */
  onModeChange?: (mode: 'closed' | 'stack' | 'card') => void;
}) {
  const [mode, setMode] = useState<Mode>('closed');
  const [selId, setSelId] = useState<string | null>(null);
  const slots = funds.length + 1; // the last slot is the empty "Add card"
  const sel = funds.find((f) => f.categoryId === selId) ?? null;
  const live = mode === 'card' && sel ? 'card' : mode === 'card' ? 'stack' : mode;

  const close = () => {
    setMode('closed');
  };
  useEffect(() => {
    onModeChange?.(live);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report changes of mode only
  }, [live]);

  /* Tap anywhere else and the cards go back into the wallet. Anything inside
     the wallet, its panel, or a sheet opened from it is "here", not "else". */
  useEffect(() => {
    if (mode === 'closed') return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('[data-gw-keep], [role="dialog"], [data-toast]')) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [mode]);

  const openTop = LID + slots * ST;
  /* Shut, the wallet shows the first two cards' name strips above its pocket. */
  const shutTop = 1.1 + (funds.length > 1 ? PEEK : 0) + PEEK;
  const pocketH = live === 'closed' ? POCKET_SHUT : POCKET;
  const bodyH = live === 'closed' ? shutTop + POCKET_SHUT : openTop + POCKET;
  const stageH = live === 'card' ? 'var(--ch)' : `${bodyH}rem`;
  const pocketTop = live === 'closed' ? `${shutTop}rem` : live === 'stack' ? `${openTop}rem` : 'calc(var(--ch) + 1.5rem)';

  const topOf = (i: number, isSel: boolean) => {
    if (live === 'closed') return `${i === 0 ? 1.1 : 1.1 + PEEK}rem`;
    if (live === 'stack') return `${LID + i * ST}rem`;
    return isSel ? '0rem' : 'calc(var(--ch) + 1.5rem)';
  };

  const tint = live === 'card' && sel ? (sel.isComplete ? 'var(--credit)' : sel.color) : 'var(--accent)';

  return (
    <div className="gw" data-live={live}>
     <div className="gw-center">
      <div className="gw-wrap" style={{ ['--stage' as string]: tint }}>
        <div className="gw-stage" style={{ height: stageH }}>
          {/* the wallet's back, behind the cards */}
          <div
            className="gw-rear"
            style={{ top: 0, height: live === 'card' ? 'var(--ch)' : `${bodyH}rem` }}
            aria-hidden
          />

          {funds.map((f, i) => {
            const isSel = live === 'card' && f.categoryId === sel?.categoryId;
            return (
              <Face
                key={f.categoryId}
                fund={f}
                tone={i % 2 === 0 ? 'white' : 'lime'}
                selected={isSel}
                hidden={(live === 'closed' && i > 1) || (live === 'card' && !isSel)}
                style={{
                  top: topOf(i, isSel),
                  zIndex: isSel ? 60 : 2 + i,
                  transitionDelay: live === 'stack' ? `${i * 55}ms` : live === 'closed' ? `${(funds.length - i) * 35}ms` : '0ms',
                  ...(live === 'closed' && i > 1 ? { opacity: 0 } : null),
                  /* Shut, each card runs down behind the pocket, so no card ever shows
                     its own bottom edge — only the one in front of it covers it. */
                  ...(live === 'closed' ? { height: `${shutTop + 6 - (i === 0 ? 1.1 : 1.1 + PEEK)}rem` } : null),
                }}
                onPick={() => {
                  if (live === 'closed') setMode('stack');
                  else if (live === 'stack') {
                    setSelId(f.categoryId);
                    setMode('card');
                  } else if (isSel) setMode('stack');
                }}
              />
            );
          })}

          <button
            type="button"
            data-gw-keep
            className="gw-card gw-new"
            data-hidden={live !== 'stack' || undefined}
            tabIndex={live === 'stack' ? 0 : -1}
            style={{ top: topOf(funds.length, false), zIndex: 2 + funds.length }}
            onClick={onNew}
          >
            <span className="gw-new-plus" aria-hidden>
              <Glyph d="M12 5v14M5 12h14" size={20} />
            </span>
            <span className="text-[15px] font-semibold">Add card</span>
          </button>

          {/* the front pocket: the wallet itself. Shut, it carries the total and
              the two things you most often want; open, it shrinks to a lip. */}
          <div
            data-gw-keep
            className="gw-pocket"
            data-shut={live === 'closed' || undefined}
            data-away={live === 'card' || undefined}
            style={{ top: pocketTop, height: `${pocketH}rem` }}
            role="button"
            tabIndex={0}
            aria-expanded={live !== 'closed'}
            aria-label={live === 'closed' ? 'Open the goals wallet' : 'Close the goals wallet'}
            onClick={() => (live === 'closed' ? setMode('stack') : close())}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (live === 'closed') setMode('stack');
                else close();
              }
            }}
          >
            {/* The raised tab: one drawn curve, so its flare is smooth at any width. */}
            <span className="gw-tab" aria-hidden>
              <svg viewBox="0 0 340 28" preserveAspectRatio="none">
                <path d="M0 28C18 28 24 24 30 14 36 4 44 0 66 0H274C296 0 304 4 310 14 316 24 322 28 340 28Z" />
              </svg>
              <span className="gw-dots">
                {Array.from({ length: Math.min(slots, 4) }, (_, i) => (
                  <i key={i} data-on={i === 0 || undefined} />
                ))}
              </span>
            </span>

            <div className="gw-shut">
              <div className="gw-mark">
                <Logo height={54} onDark />
              </div>
            </div>

            <div className="gw-lip">
              <span className="gw-pocket-t">Goals wallet</span>
              <span className="gw-pocket-s">
                {funds.length} {funds.length === 1 ? 'card' : 'cards'} · tap to close
              </span>
            </div>
          </div>
        </div>
      </div>
      {/* What you can do with the card in front, directly under it. */}
      <div data-gw-keep>
        <Collapse open={live === 'card'}>
          {sel && (
            <Actions
              key={sel.categoryId}
              fund={sel}
              onAdd={() => onAdd({ id: sel.categoryId, name: sel.name })}
              onWithdraw={() => onWithdraw({ id: sel.categoryId, name: sel.name, savedMinor: sel.savedMinor })}
              onRemove={async () => {
                await onRemove(sel);
                close();
              }}
            />
          )}
        </Collapse>
      </div>
     </div>

      {/* Its numbers on one side of the card and its deposits on the other, so a
          wide screen is used rather than left empty. On a phone they stack below. */}
      <aside className="gw-side gw-side-l" data-gw-keep inert={live !== 'card'}>
        <div className="gw-side-in">{sel && <Overview key={sel.categoryId} fund={sel} />}</div>
      </aside>
      <aside className="gw-side gw-side-r" data-gw-keep inert={live !== 'card'}>
        <div className="gw-side-in">{sel && <Deposits key={sel.categoryId} fund={sel} onEditPayment={onEditPayment} />}</div>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Face({
  fund: f,
  tone,
  selected,
  hidden,
  style,
  onPick,
}: {
  fund: Fund;
  /** The two card colours take turns down the stack. */
  tone: 'white' | 'lime';
  selected: boolean;
  hidden: boolean;
  style: CSSProperties;
  onPick: () => void;
}) {
  const st = statusOf(f);
  return (
    <div
      data-gw-keep
      className="gw-card"
      data-tone={tone}
      data-sel={selected || undefined}
      data-done={f.isComplete || undefined}
      data-hidden={hidden || undefined}
      style={{ ...style, ['--tint' as string]: f.color }}
      role="button"
      tabIndex={hidden ? -1 : 0}
      aria-label={`${f.name}, ${Math.round(f.progress * 100)}% of ${formatINR(f.targetMinor)}`}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPick();
        }
      }}
    >
      <span className="gw-orb gw-orb-a" aria-hidden />
      <span className="gw-orb gw-orb-b" aria-hidden />

      <div className="gw-head">
        <span className="gw-name-k">Goal</span>
        <span className="gw-name-v">{f.name}</span>
      </div>

      <div className="gw-foot">
        <div className="min-w-0">
          <p className="gw-label">
            Saved of {formatINR(f.targetMinor, { compact: true })}
            {f.targetDate ? ` · by ${targetLabel(f.targetDate)}` : ''}
          </p>
          <p className="gw-big">
            <CountMoney minor={f.savedMinor} />
          </p>
          <p className="gw-status" data-tone={st.tone}>
            {st.text}
          </p>
        </div>
        <Ring progress={f.progress} done={f.isComplete} />
      </div>
    </div>
  );
}

function Ring({ progress, done }: { progress: number; done: boolean }) {
  return (
    <span className="gw-ring" aria-hidden>
      <svg viewBox="0 0 56 56" width="56" height="56">
        <circle cx="28" cy="28" r="23" fill="none" stroke="rgba(16,35,28,.14)" strokeWidth="5" />
        <circle
          cx="28"
          cy="28"
          r="23"
          fill="none"
          stroke="#10231c"
          strokeWidth="5"
          strokeLinecap="round"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={1 - progress}
          transform="rotate(-90 28 28)"
          className="gw-ring-fill"
        />
      </svg>
      <span className="gw-ring-t num">{done ? '✓' : `${Math.round(progress * 100)}%`}</span>
    </span>
  );
}

function Glyph({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */

function Actions({
  fund: f,
  onAdd,
  onWithdraw,
  onRemove,
}: {
  fund: Fund;
  onAdd: () => void;
  onWithdraw: () => void;
  onRemove: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="gw-panel">
      <div className="gw-actions">
        <Action label="Add money" primary onClick={onAdd} icon={<Glyph d="M12 5v14M5 12h14" />} />
        <Action label="Take out" disabled={f.savedMinor <= 0} onClick={onWithdraw} icon={<Glyph d="M12 19V5M6 11l6-6 6 6" />} />
        <Action label="Remove" danger onClick={() => setConfirm(true)} icon={<Glyph d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />} />
      </div>

      {confirm && (
        <div className="gw-confirm" role="alertdialog" aria-label={`Remove ${f.name}`}>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold">Remove {f.name}?</p>
            <p className="micro normal-case mt-0.5">Your deposits stay, filed under Investments.</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirm(false)}>
              Keep
            </button>
            <button
              type="button"
              className="btn"
              style={{ background: 'var(--rule-red)', color: '#fff' }}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onRemove();
                } finally {
                  setBusy(false);
                  setConfirm(false);
                }
              }}
            >
              {busy ? 'Removing…' : 'Remove'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Overview({ fund: f }: { fund: Fund }) {
  const st = statusOf(f);
  const tiles: { k: string; v: string; accent?: boolean }[] = [
    { k: 'To go', v: formatINR(f.remainingMinor) },
    f.requiredPerMonthMinor != null && !f.isComplete
      ? { k: 'Needed a month', v: formatINR(f.requiredPerMonthMinor), accent: true }
      : { k: 'Put in this month', v: formatINR(f.thisMonthMinor) },
    { k: 'Target date', v: f.targetDate ? targetLabel(f.targetDate) : 'Not set' },
    f.projectedDate && !f.isComplete ? { k: 'At your pace', v: targetLabel(f.projectedDate) } : { k: 'Deposits', v: String(f.contributionCount) },
  ];
  return (
    <section className="gw-fade">
      <h3 className="gw-gh">Overview</h3>
      <div className="gw-status-b" data-tone={st.tone}>
        <span className="gw-status-dot" />
        <span className="text-[14px] font-semibold">{st.text}</span>
        <span className="micro ml-auto num">{Math.round(f.progress * 100)}% of {formatINR(f.targetMinor, { compact: true })}</span>
      </div>
      <div className="gw-bar2" aria-hidden>
        <span style={{ width: `${f.progress * 100}%` }} />
      </div>
      <div className="gw-tiles">
        {tiles.map((t) => (
          <div key={t.k} className="gw-tile" data-accent={t.accent || undefined}>
            <p className="micro">{t.k}</p>
            <p className="num gw-tile-v">{t.v}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

type Withdrawal = { id: string; amountMinor: number; date: string; note: string | null };

function Deposits({ fund: f, onEditPayment }: { fund: Fund; onEditPayment: (id: string) => void }) {
  const { mutate } = useSWRConfig();
  const { data } = useSWR<{ items: Transaction[] }>(`/api/transactions${qs({ categoryIds: [f.categoryId], limit: 8 })}`);
  const out = useSWR<{ items: Withdrawal[] }>(`/api/funds/${f.categoryId}/withdrawals`);
  const [undoing, setUndoing] = useState<string | null>(null);

  type Row = { key: string; date: string; amountMinor: number; note: string | null; taken?: boolean; id: string };
  const rows: Row[] = [
    ...(data?.items ?? []).map((t) => ({ key: `d${t.id}`, id: t.id, date: t.date, amountMinor: t.amountMinor, note: t.note })),
    ...(out.data?.items ?? []).map((w) => ({ key: `w${w.id}`, id: w.id, date: w.date, amountMinor: w.amountMinor, note: w.note, taken: true })),
  ]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 10);

  async function undo(id: string) {
    await api.del(`/api/withdrawals/${id}`);
    setUndoing(null);
    await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
  }

  return (
    <section className="gw-fade">
      <h3 className="gw-gh">Activity{f.contributionCount ? ` · ${f.contributionCount} in` : ''}{f.withdrawnMinor ? ` · ${formatINR(f.withdrawnMinor, { compact: true })} out` : ''}</h3>
      <ul className="gw-group">
        {!data ? (
          <li className="gw-li muted text-[13px]">Loading…</li>
        ) : rows.length === 0 ? (
          <li className="gw-li muted text-[13px]">Nothing put in yet — tap Add money to start.</li>
        ) : (
          rows.map((t) => (
            <li key={t.key}>
              <button
                type="button"
                className="gw-li gw-li-btn"
                onClick={() => {
                  if (!t.taken) return onEditPayment(t.id);
                  if (undoing === t.id) void undo(t.id);
                  else setUndoing(t.id);
                }}
              >
                <span className="min-w-0 text-left">
                  <span className="block text-[13.5px] font-medium">{fullDayLabel(t.date)}</span>
                  <span className="block micro truncate normal-case mt-0.5">
                    {undoing === t.id ? 'Tap again to undo this withdrawal' : t.taken ? `Taken out${t.note ? ` · ${t.note}` : ''}` : t.note}
                  </span>
                </span>
                <span className="num text-[14px] font-semibold shrink-0" style={{ color: t.taken ? TONE.warn : TONE.good }}>
                  {t.taken ? '−' : '+'}
                  {formatINR(t.amountMinor)}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </section>
  );
}

function Action({
  label,
  icon,
  onClick,
  primary,
  danger,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button type="button" disabled={disabled} className="gw-act" data-primary={primary || undefined} data-danger={danger || undefined} onClick={onClick}>
      <span className="gw-act-disc">{icon}</span>
      <span className="gw-act-l">{label}</span>
    </button>
  );
}
