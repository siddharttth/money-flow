'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import useSWR, { useSWRConfig } from 'swr';
import { api, RequestError } from '@/lib/client';
import { todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { Category, Expense, Person } from '@/lib/types';
import { ChipRow } from './ui';
import { PersonPicker } from './person-picker';
import { Icon, resolveIcon } from './icons';
import { byRecency, pushRecent, readRecents, type Recents } from './expense-form';
import { useReducedMotion } from './motion';
import { Calendar, isoAddDays } from './calendar';

/*
 * THE ADD FLOW
 * ------------
 * One question at a time, instead of one long form.
 *
 *   1. How much?      — the amount, and only a date and a note beside it.
 *   2. What was it?   — spent, came in, lent, or borrowed.
 *   3. The details    — and only the ones that kind needs: a category and who
 *                       it was with for spending, a source for income, a
 *                       person for a loan.
 *   4. Done           — a tick, the way a payment confirms.
 *
 * Saving goes through the same endpoints the old forms used, so nothing
 * downstream changes. Editing an existing entry still opens the full form;
 * this is the way in for a new one.
 */

type Kind = 'expense' | 'income' | 'lent' | 'borrowed';
type Step = 'amount' | 'kind' | 'details' | 'done';

const KINDS: { key: Kind; title: string; hint: string; tone?: string; glyph: string }[] = [
  { key: 'expense', title: 'Spent', hint: 'Money you paid out', glyph: 'M7 17L17 7M9 7h8v8' },
  { key: 'income', title: 'Came in', hint: 'Pay, a refund, a gift', tone: 'var(--credit)', glyph: 'M17 7L7 17M7 9v8h8' },
  { key: 'lent', title: 'I lent', hint: 'You gave someone money', tone: 'var(--rule-red)', glyph: 'M12 19V5M6 11l6-6 6 6' },
  { key: 'borrowed', title: 'I borrowed', hint: 'Someone gave you money', tone: 'var(--credit)', glyph: 'M12 5v14M6 13l6 6 6-6' },
];

const DONE_TITLE: Record<Kind, string> = {
  expense: 'Expense saved',
  income: 'Income recorded',
  lent: 'Loan recorded',
  borrowed: 'Borrowing recorded',
};

/** The date of the last entry saved here, kept on this device. Logging a batch
 *  of older entries is common, and each one used to start again from today. */
const LAST_DATE_KEY = 'mf-last-date';
function readLastDate(): string | null {
  try {
    const v = localStorage.getItem(LAST_DATE_KEY);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}
function writeLastDate(iso: string) {
  try {
    localStorage.setItem(LAST_DATE_KEY, iso);
  } catch {
    /* a nicety, not a requirement */
  }
}

const SAVE_LABEL: Record<Kind, string> = {
  expense: 'Save expense',
  income: 'Save income',
  lent: 'Save loan',
  borrowed: 'Save borrowing',
};

function tick(ms = 10) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
}

export function QuickAdd({
  onSaved,
  goal,
}: {
  onSaved: (message: string, keepOpen: boolean) => void;
  /** Set when opened from a goal: amount, date and note, then straight in. */
  goal?: { id: string; name: string; withdraw?: boolean; savedMinor?: number };
}) {
  const { mutate } = useSWRConfig();
  const reduced = useReducedMotion();
  const { data: catData } = useSWR<{ items: Category[] }>('/api/categories');
  const { data: personData } = useSWR<{ items: Person[] }>('/api/people');

  const [step, setStep] = useState<Step>('amount');
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [personTouched, setPersonTouched] = useState(false);
  const [multi, setMulti] = useState(false);
  const [lendShares, setLendShares] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<Recents>({ categories: [], people: [] });
  const [summary, setSummary] = useState<{ title: string; minor: number; line: string } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const [calOpen, setCalOpen] = useState(false);
  const [lastDate, setLastDate] = useState<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRecents(readRecents());
    setLastDate(readLastDate());
    if (window.matchMedia('(pointer: fine)').matches) amountRef.current?.focus();
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  const value = Number(amount);
  const amountOk = amount !== '' && Number.isFinite(value) && value > 0;
  const minor = Math.round(value * 100) || 0;

  const go = useCallback((next: Step, d: 'fwd' | 'back' = 'fwd') => {
    setDir(d);
    setStep(next);
  }, []);

  /* ---------- what each kind needs ---------- */

  const all = catData?.items ?? [];
  const { spendCats, investing, incomeCats } = useMemo(
    () => ({
      spendCats: byRecency(all.filter((c) => c.kind === 'expense'), recents.categories),
      investing: byRecency(all.filter((c) => c.kind === 'investment'), recents.categories),
      incomeCats: byRecency(all.filter((c) => c.kind === 'income'), recents.categories),
    }),
    [all, recents.categories],
  );
  const everyone = personData?.items ?? [];
  const peers = everyone.filter((p) => !p.isSelf);
  const people = useMemo(() => byRecency(everyone, recents.people), [everyone, recents.people]);

  /* Spending defaults to "Me", and stays provisional until someone else is
     picked — so the common case needs no tap at all. */
  useEffect(() => {
    if (kind !== 'expense' || personTouched || personIds.length) return;
    const me = everyone.find((p) => p.isSelf);
    if (me) setPersonIds([me.id]);
  }, [kind, everyone, personTouched, personIds.length]);

  /* One other person means nothing to choose between. */
  useEffect(() => {
    if ((kind !== 'lent' && kind !== 'borrowed') || personIds.length || peers.length !== 1) return;
    setPersonIds([peers[0].id]);
  }, [kind, peers, personIds.length]);

  function chooseKind(k: Kind) {
    tick(6);
    if (k !== kind) {
      setKind(k);
      setCategoryId('');
      setPersonIds([]);
      setPersonTouched(false);
      setMulti(false);
      setLendShares(false);
      setError(null);
    }
    go('details');
  }

  function selectPerson(id: string) {
    setPersonTouched(true);
    setPersonIds((prev) => {
      if (kind === 'lent' || kind === 'borrowed') return [id];
      if (multi) return prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id];
      return [id];
    });
  }

  const others = personIds.filter((id) => !everyone.find((p) => p.id === id)?.isSelf);
  const othersShareMinor =
    personIds.length > 1 ? Math.round(minor * (others.length / personIds.length)) : 0;

  const detailsOk =
    kind === 'expense' || kind === 'income' ? !!categoryId : kind ? personIds.length === 1 : false;

  /* ---------- saving ---------- */

  async function saveToGoal() {
    if (!goal || !amountOk || saving) return;
    setSaving(true);
    setError(null);
    if (goal.withdraw && goal.savedMinor != null && minor > goal.savedMinor) {
      setSaving(false);
      setError(`Only ${formatINR(goal.savedMinor)} is saved in ${goal.name}`);
      return;
    }
    try {
      if (goal.withdraw) {
        await api.post(`/api/funds/${goal.id}/withdrawals`, {
          amount: Math.round(value * 100) / 100,
          date: entryDate,
          note: note.trim() || null,
        });
      } else {
        await api.post<Expense>('/api/expenses', {
          amount: Math.round(value * 100) / 100,
          categoryId: goal.id,
          expenseDate: entryDate,
          note: note.trim() || null,
          personIds: [],
          lendShares: false,
        });
        pushRecent('categories', goal.id);
      }
      writeLastDate(entryDate);
      setLastDate(entryDate);
      await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
      setSummary({ title: goal.withdraw ? 'Taken out of your goal' : 'Added to your goal', minor, line: goal.name });
      tick(18);
      go('done');
      closeTimer.current = setTimeout(() => onSaved('', false), 2400);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save this');
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (!kind || !amountOk || !detailsOk || saving) return;
    setSaving(true);
    setError(null);
    const rupees = Math.round(value * 100) / 100;
    try {
      let line = '';
      if (kind === 'lent' || kind === 'borrowed') {
        const p = peers.find((x) => x.id === personIds[0]);
        await api.post('/api/ledger', {
          personId: personIds[0],
          direction: kind === 'lent' ? 'out' : 'in',
          amount: rupees,
          entryDate,
          note: note.trim() || null,
        });
        pushRecent('people', personIds[0]);
        line = p ? (kind === 'lent' ? `to ${p.name}` : `from ${p.name}`) : '';
      } else {
        const cat = all.find((c) => c.id === categoryId);
        await api.post<Expense>('/api/expenses', {
          amount: rupees,
          categoryId,
          expenseDate: entryDate,
          note: note.trim() || null,
          personIds: kind === 'income' ? [] : personIds,
          lendShares: kind === 'expense' && lendShares && others.length > 0 && personIds.length > 1,
        });
        pushRecent('categories', categoryId);
        if (kind === 'expense') personIds.forEach((id) => pushRecent('people', id));
        const who =
          kind === 'expense'
            ? personIds
                .map((id) => everyone.find((p) => p.id === id))
                .filter((p) => p && !p.isSelf)
                .map((p) => p!.name)
            : [];
        line = [cat?.name, who.length ? `with ${who.join(', ')}` : ''].filter(Boolean).join(' · ');
      }
      setRecents(readRecents());
      writeLastDate(entryDate);
      setLastDate(entryDate);
      await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });

      setSummary({ title: DONE_TITLE[kind], minor, line });
      tick(18);
      go('done');
      /* Let the tick land, then get out of the way. */
      closeTimer.current = setTimeout(() => onSaved('', false), 2400);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save this');
    } finally {
      setSaving(false);
    }
  }

  function another() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setAmount('');
    setNote('');
    setKind(null);
    setCategoryId('');
    setPersonIds([]);
    setPersonTouched(false);
    setMulti(false);
    setLendShares(false);
    setSummary(null);
    go('amount', 'back');
    window.setTimeout(() => amountRef.current?.focus(), 60);
  }

  /* Number keys pick a kind; ⌘/Ctrl+Enter saves from the details step. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
      if (step === 'kind' && !typing && !e.metaKey && !e.ctrlKey) {
        const i = Number(e.key) - 1;
        if (i >= 0 && i < KINDS.length) chooseKind(KINDS[i].key);
      }
      if (step === 'details' && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- pieces ---------- */

  const yesterday = isoAddDays(todayISO(), -1);
  const dateLabel =
    entryDate === todayISO()
      ? 'Today'
      : entryDate === yesterday
        ? 'Yesterday'
        : new Date(entryDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

  const chip = (c: Category) => (
    <button
      key={c.id}
      type="button"
      className="chip"
      data-selected={categoryId === c.id}
      onClick={() => {
        tick(5);
        setCategoryId(c.id);
      }}
      style={categoryId === c.id ? { background: c.color, borderColor: c.color, color: '#fff' } : undefined}
    >
      <span className="inline-flex" style={{ color: categoryId === c.id ? 'inherit' : c.color }} aria-hidden>
        <Icon name={resolveIcon(c.icon)} size={15} />
      </span>
      {c.name}
    </button>
  );

  const stepNo = step === 'amount' ? 0 : step === 'kind' ? 1 : 2;

  /* The amount stays on screen once it is entered — tap it to change it. */
  const recap = (
    <button type="button" className="qa-recap" onClick={() => go('amount', 'back')} aria-label="Change the amount">
      <span className="num text-[22px] font-semibold">{formatINR(minor)}</span>
      <span className="muted text-[12.5px]">
        {dateLabel}
        {note.trim() ? ` · ${note.trim()}` : ''}
      </span>
      <span className="qa-recap-edit" aria-hidden>
        Edit
      </span>
    </button>
  );

  return (
    <div className="qa">
      {step !== 'done' && !goal && (
        <div className="flex items-center gap-3 mb-5">
          {step !== 'amount' ? (
            <button
              type="button"
              className="qa-back"
              aria-label="Back"
              onClick={() => go(step === 'details' ? 'kind' : 'amount', 'back')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
          ) : (
            <span className="w-9" aria-hidden />
          )}
          <div className="flex-1 flex items-center justify-center gap-1.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className="qa-dot" data-on={i <= stepNo || undefined} data-now={i === stepNo || undefined} />
            ))}
          </div>
          <span className="w-9" aria-hidden />
        </div>
      )}

      <div key={step} className={reduced ? '' : dir === 'fwd' ? 'qa-in-fwd' : 'qa-in-back'}>
        {/* 1 — HOW MUCH */}
        {step === 'amount' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!amountOk) return;
              if (goal) void saveToGoal();
              else go('kind');
            }}
            className="space-y-6"
          >
            <div>
              <p className="text-center muted text-[13px] mb-2">{goal ? (goal.withdraw ? `How much out of ${goal.name}?` : `How much into ${goal.name}?`) : 'How much?'}</p>
              <div className="qa-amount">
                <span className="qa-rupee" data-on={amountOk || undefined}>
                  ₹
                </span>
                <input
                  ref={amountRef}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
                  inputMode="decimal"
                  placeholder="0"
                  autoComplete="off"
                  aria-label="Amount"
                  className="qa-amount-input"
                  size={Math.max(1, amount.length || 1)}
                />
              </div>
              {amountOk && (
                <p className="text-center muted text-[12px] mt-1.5 num">{formatINR(minor, { decimals: minor % 100 !== 0 })}</p>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button type="button" className="chip" data-selected={entryDate === todayISO()} onClick={() => { setEntryDate(todayISO()); setCalOpen(false); }}>
                  Today
                </button>
                <button type="button" className="chip" data-selected={entryDate === yesterday} onClick={() => { setEntryDate(yesterday); setCalOpen(false); }}>
                  Yesterday
                </button>
                <button
                  type="button"
                  className="chip"
                  data-selected={calOpen || (dateLabel !== 'Today' && dateLabel !== 'Yesterday')}
                  aria-expanded={calOpen}
                  onClick={() => {
                    /* Opening from Today or Yesterday jumps to the last date you
                       logged, so the calendar is already where you were working. */
                    if (!calOpen && lastDate && lastDate !== entryDate && (entryDate === todayISO() || entryDate === yesterday)) {
                      setEntryDate(lastDate);
                    }
                    setCalOpen((o) => !o);
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" />
                  </svg>
                  {dateLabel !== 'Today' && dateLabel !== 'Yesterday' ? dateLabel : 'Pick a date'}
                </button>
              </div>
              {calOpen && (
                <Calendar
                  value={entryDate}
                  onPick={(iso) => {
                    setEntryDate(iso);
                    window.setTimeout(() => setCalOpen(false), 160);
                  }}
                />
              )}
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a note (optional)"
                aria-label="Note"
                maxLength={500}
                className="input text-center"
              />
            </div>

            <button type="submit" className="btn btn-primary w-full" style={{ height: '3.25rem' }} disabled={!amountOk}>
              {goal ? (saving ? 'Saving…' : goal.withdraw ? `Take out of ${goal.name}` : `Add to ${goal.name}`) : 'Continue'}
            </button>
            {goal && error && (
              <p className="text-center text-[13px]" style={{ color: 'var(--rule-red)' }} role="alert">
                {error}
              </p>
            )}
          </form>
        )}

        {/* 2 — WHAT WAS IT */}
        {step === 'kind' && (
          <div className="space-y-5">
            {recap}
            <p className="text-center text-[15px] font-semibold">What was this?</p>
            <div className="grid grid-cols-2 gap-3">
              {KINDS.map((k, i) => (
                <button
                  key={k.key}
                  type="button"
                  className="qa-kind"
                  data-selected={kind === k.key || undefined}
                  style={{ ['--i' as string]: i }}
                  onClick={() => chooseKind(k.key)}
                >
                  <span
                    className="qa-kind-disc"
                    style={k.tone ? { background: `color-mix(in oklab, ${k.tone} 16%, transparent)`, color: k.tone } : undefined}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d={k.glyph} />
                    </svg>
                  </span>
                  <span className="block text-[15px] font-semibold mt-3">{k.title}</span>
                  <span className="block text-[12px] muted mt-0.5 leading-snug">{k.hint}</span>
                  <span className="qa-key hidden sm:flex" aria-hidden>
                    {i + 1}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 3 — THE DETAILS THAT KIND NEEDS */}
        {step === 'details' && kind && (
          <div className="space-y-5">
            {recap}

            {(kind === 'expense' || kind === 'income') && (
              <div>
                <p className="label">{kind === 'income' ? 'Where did it come from?' : 'Which category?'}</p>
                {(kind === 'income' ? incomeCats : spendCats).length === 0 ? (
                  kind === 'income' ? (
                    <div className="rounded-xl p-4 text-center" style={{ background: 'var(--surface-2)' }}>
                      <p className="muted text-[13px] leading-relaxed">Nowhere to file this yet.</p>
                      <Link href="/settings?add=income" className="btn btn-primary mt-3 inline-flex">
                        Add an income source
                      </Link>
                    </div>
                  ) : (
                    <p className="muted text-sm">Loading categories…</p>
                  )
                ) : (
                  <ChipRow>{(kind === 'income' ? incomeCats : spendCats).map(chip)}</ChipRow>
                )}

                {kind === 'expense' && investing.length > 0 && (
                  <div className="mt-4">
                    <p className="muted text-[11px] uppercase tracking-[0.08em] mb-2">Investing · kept, not spent</p>
                    <ChipRow>{investing.map(chip)}</ChipRow>
                  </div>
                )}
              </div>
            )}

            {kind === 'expense' && (
              <div>
                <span className="label">Who was it with?</span>
                <PersonPicker
                  people={people}
                  selectedIds={personIds}
                  onSelect={selectPerson}
                  onCreated={(p) => {
                    setPersonTouched(true);
                    setPersonIds((prev) => (multi ? [...prev, p.id] : [p.id]));
                  }}
                  extra={
                    <button type="button" className="chip" data-selected={multi} onClick={() => setMulti((m) => !m)}>
                      {multi ? '✓ Multiple' : '＋ Multiple'}
                    </button>
                  }
                />
                {personIds.length > 1 && (
                  <div className="mt-3">
                    <p className="muted text-xs">
                      One {formatINR(minor)} expense, split {personIds.length} ways — about{' '}
                      {formatINR(Math.round(minor / personIds.length))} each.
                    </p>
                    {others.length > 0 && (
                      <button type="button" className="chip mt-2.5" data-selected={lendShares} onClick={() => setLendShares((v) => !v)}>
                        {lendShares ? '✓' : '＋'} They owe me their share
                        {lendShares && othersShareMinor > 0 && <span className="num opacity-80">· {formatINR(othersShareMinor)}</span>}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {(kind === 'lent' || kind === 'borrowed') && (
              <div>
                <span className="label">{kind === 'lent' ? 'Who did you lend it to?' : 'Who did you borrow it from?'}</span>
                <PersonPicker
                  people={peers}
                  selectedIds={personIds}
                  onSelect={selectPerson}
                  onCreated={(p) => setPersonIds([p.id])}
                />
              </div>
            )}

            {error && (
              <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
                {error}
              </p>
            )}

            <div className="sheet-actions">
              <p className="muted text-xs flex-1 hidden sm:block">
                {detailsOk ? '⌘/Ctrl + Enter saves' : kind === 'expense' || kind === 'income' ? 'Pick a category' : 'Pick a person'}
              </p>
              <button
                type="button"
                className="btn btn-primary flex-1 sm:flex-none sm:min-w-[11rem]"
                style={{ height: '3rem' }}
                disabled={!detailsOk || saving}
                onClick={() => void save()}
              >
                {saving ? 'Saving…' : SAVE_LABEL[kind]}
              </button>
            </div>
          </div>
        )}

        {/* 4 — DONE */}
        {step === 'done' && summary && (
          <div className="qa-done text-center py-6">
            <TickBurst />
            <p className="muted text-[13px] mt-5">{summary.title}</p>
            <p className="num text-[40px] font-semibold tracking-tight leading-none mt-1.5 qa-done-rise" style={{ ['--i' as string]: 0 }}>
              {formatINR(summary.minor, { decimals: summary.minor % 100 !== 0 })}
            </p>
            {summary.line && (
              <p className="muted text-[14px] mt-2 qa-done-rise" style={{ ['--i' as string]: 1 }}>
                {summary.line}
              </p>
            )}
            <div className="flex gap-2.5 justify-center mt-7 qa-done-rise" style={{ ['--i' as string]: 2 }}>
              <button type="button" className="btn btn-ghost" onClick={another}>
                ＋ Add another
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (closeTimer.current) clearTimeout(closeTimer.current);
                  onSaved('', false);
                }}
              >
                Done
              </button>
            </div>
            <span className="qa-closebar" aria-hidden />
          </div>
        )}
      </div>
    </div>
  );
}

/** The confirmation mark: a ring that draws itself, a tick that follows, and a pulse that leaves. */
function TickBurst(): ReactNode {
  return (
    <div className="tick-wrap" role="img" aria-label="Saved">
      <span className="tick-pulse" aria-hidden />
      <span className="tick-pulse tick-pulse-2" aria-hidden />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <span key={i} className="tick-spark" style={{ ['--a' as string]: `${i * 45}deg` }} aria-hidden />
      ))}
      <svg className="tick-svg" width="96" height="96" viewBox="0 0 96 96" fill="none" aria-hidden>
        <circle className="tick-fill" cx="48" cy="48" r="38" />
        <circle className="tick-ring" cx="48" cy="48" r="38" pathLength="1" />
        <path className="tick-check" d="M31 49.5l11.5 11.5L66 36" pathLength="1" />
      </svg>
    </div>
  );
}
