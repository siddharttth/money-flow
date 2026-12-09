'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { api, RequestError } from '@/lib/client';
import { todayISO } from '@/lib/dates';
import type { Category, Expense, Person } from '@/lib/types';
import { ChipRow } from './ui';
import { PersonPicker } from './person-picker';
import { formatINR } from '@/lib/money';
import { Icon, resolveIcon } from '@/components/icons';
import Link from 'next/link';
import { useDeleteEntry } from './use-delete-entry';

/** Categories and people the user picked most recently, surfaced first so the
 *  common case is a single tap. Stored locally — no server round trip. */
const RECENT_KEY = 'mf-recent';

export type Recents = { categories: string[]; people: string[] };

export function readRecents(): Recents {
  try {
    return { categories: [], people: [], ...JSON.parse(localStorage.getItem(RECENT_KEY) || '{}') };
  } catch {
    return { categories: [], people: [] };
  }
}

export function pushRecent(kind: keyof Recents, id: string) {
  try {
    const r = readRecents();
    r[kind] = [id, ...r[kind].filter((x) => x !== id)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(r));
  } catch {
    /* private mode / storage disabled — recents are a nicety, not a requirement */
  }
}

/** Orders a list so recently-used entries float to the front. */
export function byRecency<T extends { id: string }>(items: T[], recent: string[]): T[] {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99));
}

export function ExpenseForm({
  existing,
  onSaved,
  onDeleted,
  keepOpenAfterSave = false,
  /**
   * 'income' turns this into the pay form: income categories instead of
   * spending ones, no person picker, and wording that does not call a salary
   * an expense. The row it writes is identical — one table, one create call,
   * and `kind` on the category is what makes it income.
   */
  mode = 'expense',
}: {
  existing?: Expense;
  onSaved: (e: Expense, again: boolean) => void;
  /** Editing only: called after the entry has been deleted from this sheet. */
  onDeleted?: () => void;
  keepOpenAfterSave?: boolean;
  mode?: 'expense' | 'income';
}) {
  const isIncome = mode === 'income';
  const { mutate } = useSWRConfig();
  const deleteEntry = useDeleteEntry();
  const { data: catData } = useSWR<{ items: Category[] }>('/api/categories');
  const { data: personData } = useSWR<{ items: Person[] }>('/api/people');

  const [amount, setAmount] = useState(existing ? String(existing.amount) : '');
  const [categoryId, setCategoryId] = useState(existing?.category.id ?? '');
  const [personIds, setPersonIds] = useState<string[]>(existing?.people.map((p) => p.id) ?? []);
  // "Me" is applied automatically, so the first explicit tap should REPLACE it
  // rather than add to it — otherwise every expense for someone else costs an
  // extra tap to uncheck yourself.
  const [personTouched, setPersonTouched] = useState(!!existing);
  // Multi-select is opt-in. Tapping a chip normally just switches person,
  // which is what almost every entry needs and requires no unchecking.
  const [multi, setMulti] = useState((existing?.people.length ?? 0) > 1);
  const [lendShares, setLendShares] = useState(false);
  const [expenseDate, setExpenseDate] = useState(existing?.expenseDate ?? todayISO());
  const [note, setNote] = useState(existing?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recents, setRecents] = useState<Recents>({ categories: [], people: [] });
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRecents(readRecents());
    /*
     * Only where a keyboard is already present. iOS will not raise the software
     * keyboard for a programmatic focus — it needs a real gesture — so on a
     * phone this bought nothing and cost a scroll jump as the sheet opened.
     */
    if (window.matchMedia('(pointer: fine)').matches) amountRef.current?.focus();
  }, []);

  /*
   * Income categories never belong in the expense list and vice versa. Before
   * this, "Salary" sat among the spending chips where one stray tap filed a
   * month's pay as an expense.
   *
   * Investment categories stay loggable here — a SIP is still something you
   * type in — but they sit in their own row under their own heading, because
   * putting them in with groceries is exactly the confusion the whole
   * "investing is not spending" rule exists to prevent.
   */
  const { categories, investing } = useMemo(() => {
    const pool = (catData?.items ?? []).filter((c) =>
      isIncome ? c.kind === 'income' : c.kind !== 'income',
    );
    return {
      categories: byRecency(
        pool.filter((c) => isIncome || c.kind !== 'investment'),
        recents.categories,
      ),
      investing: isIncome ? [] : byRecency(
        pool.filter((c) => c.kind === 'investment'),
        recents.categories,
      ),
    };
  }, [catData, recents.categories, isIncome]);

  // Default a new expense to "Me" — spending on yourself is the common case,
  // and it stays provisional until the user picks someone else.
  useEffect(() => {
    if (isIncome || existing || personTouched || personIds.length) return;
    const me = personData?.items.find((p) => p.isSelf);
    if (me) setPersonIds([me.id]);
  }, [personData, existing, personTouched, personIds.length]);
  const people = useMemo(() => byRecency(personData?.items ?? [], recents.people), [personData, recents.people]);

  const amountValue = Number(amount);
  const valid = amount !== '' && Number.isFinite(amountValue) && amountValue > 0 && !!categoryId;

  // Everyone on the expense who is not you — the ones who could owe you.
  const others = personIds.filter((id) => !personData?.items.find((p) => p.id === id)?.isSelf);
  const othersCount = others.length;
  const othersShareMinor =
    personIds.length > 1
      ? Math.round((Math.round(amountValue * 100) || 0) * (othersCount / personIds.length))
      : 0;

  async function submit(addAnother: boolean) {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);

    const payload = {
      amount: Math.round(amountValue * 100) / 100,
      categoryId,
      expenseDate,
      note: note.trim() || null,
      personIds,
      lendShares: lendShares && othersCount > 0 && personIds.length > 1,
    };

    try {
      const saved = existing
        ? await api.patch<Expense>(`/api/expenses/${existing.id}`, payload)
        : await api.post<Expense>('/api/expenses', payload);

      pushRecent('categories', categoryId);
      personIds.forEach((id) => pushRecent('people', id));
      setRecents(readRecents());

      // Every view derives from these endpoints, so revalidating the whole
      // namespace is what keeps dashboards/analytics from showing stale totals.
      await mutate((key) => typeof key === 'string' && key.startsWith('/api/'), undefined, { revalidate: true });

      if (addAnother) {
        setAmount('');
        setNote('');
        amountRef.current?.focus();
      }
      onSaved(saved, addAnother);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save this expense');
    } finally {
      setSaving(false);
    }
  }

  function selectPerson(id: string) {
    setPersonTouched(true);
    setPersonIds((prev) => {
      // Multi mode (or a deliberate long-press) toggles; otherwise a tap simply
      // switches to that person, so switching never needs an uncheck first.
      if (multi) return prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id];
      return [id];
    });
  }

  const categoryChip = (c: Category) => (
    <button
      key={c.id}
      type="button"
      className="chip"
      data-selected={categoryId === c.id}
      onClick={() => setCategoryId(c.id)}
      style={categoryId === c.id ? { background: c.color, borderColor: c.color, color: '#fff' } : undefined}
    >
      {/* Carries its own colour when unselected, so the grid is scannable by
          hue before it is readable by name. */}
      <span className="inline-flex" style={{ color: categoryId === c.id ? 'inherit' : c.color }} aria-hidden>
        <Icon name={resolveIcon(c.icon)} size={15} />
      </span>
      {c.name}
    </button>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      onKeyDown={(e) => {
        // Cmd/Ctrl+Enter saves and immediately queues another entry.
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          submit(!existing && keepOpenAfterSave);
        }
      }}
      className="space-y-5"
    >
      <div>
        <label className="label" htmlFor="amount">
          {isIncome ? 'How much came in' : 'Amount'}
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl muted">₹</span>
          <input
            id="amount"
            ref={amountRef}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            /* decimal keypad on phones, no spinner arrows */
            inputMode="decimal"
            placeholder="0"
            autoComplete="off"
            className="input text-3xl font-semibold tabular"
            style={{ paddingLeft: '2.6rem', paddingTop: '0.9rem', paddingBottom: '0.9rem' }}
          />
        </div>
      </div>

      <div>
        <label className="label">{isIncome ? 'Source' : 'Category'}</label>
        {categories.length === 0 ? (
          isIncome ? (
            /* A dead end here is what sent people hunting through Settings for
               a field that did not exist. It is a link now. */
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
          <ChipRow>{categories.map(categoryChip)}</ChipRow>
        )}

        {investing.length > 0 && (
          <div className="mt-4">
            <p className="muted text-[11px] uppercase tracking-[0.08em] mb-2">
              Investing · kept, not spent
            </p>
            <ChipRow>{investing.map(categoryChip)}</ChipRow>
          </div>
        )}
      </div>

      {/* Nobody is "with" a salary. */}
      {!isIncome && (
        <div>
          <span className="label">Person</span>
          <PersonPicker
            people={people}
            selectedIds={personIds}
            onSelect={selectPerson}
            onCreated={(p) => {
              setPersonTouched(true);
              setPersonIds((prev) => (multi ? [...prev, p.id] : [p.id]));
            }}
            extra={
              /* Splitting across people is rare, so it is opt-in rather than the
                 default behaviour every single-person entry has to work around. */
              <button
                type="button"
                className="chip"
                data-selected={multi}
                onClick={() => setMulti((m) => !m)}
                title="Tag several people on this one expense"
              >
                {multi ? '✓ Multiple' : '＋ Multiple'}
              </button>
            }
          />

          {personIds.length > 1 && (
            <div className="mt-3">
              <p className="muted text-xs">
                Still one ₹{amount || '0'} expense, split {personIds.length} ways — about ₹
                {Math.round((Number(amount) || 0) / personIds.length).toLocaleString('en-IN')} against each of them.
              </p>

              {/*
                The one place the two halves of this app meet. Tagging people
                already works out their shares; without this the app knows what
                each of them owes you and never says so.
              */}
              {othersCount > 0 && !existing && (
                <button
                  type="button"
                  className="chip mt-2.5"
                  data-selected={lendShares}
                  onClick={() => setLendShares((v) => !v)}
                >
                  {lendShares ? '✓' : '＋'} They owe me their share
                  {lendShares && othersShareMinor > 0 && (
                    <span className="num opacity-80">· {formatINR(othersShareMinor)}</span>
                  )}
                </button>
              )}
              {lendShares && othersCount > 0 && (
                <p className="muted text-[11px] mt-1.5">
                  Adds {othersCount} {othersCount === 1 ? 'entry' : 'entries'} to the ledger. Spending is unchanged —
                  lending never counts as spending.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="label" htmlFor="date">
            Date
          </label>
          <input
            id="date"
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            className="input"
          />
          <div className="flex gap-2 mt-2">
            <button type="button" className="chip" onClick={() => setExpenseDate(todayISO())}>
              Today
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                const d = new Date();
                d.setDate(d.getDate() - 1);
                setExpenseDate(d.toISOString().slice(0, 10));
              }}
            >
              Yesterday
            </button>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="note">
            Note
          </label>
          <input
            id="note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={isIncome ? 'September pay, bonus, refund…' : 'Dinner, cab, groceries…'}
            className="input"
            maxLength={500}
          />
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
          {error}
        </p>
      )}

      <p className="muted text-xs hidden sm:block text-right">Tip: ⌘/Ctrl + Enter saves instantly</p>

      {/* Sticky so Save stays reachable without scrolling back down the sheet.
          One row only — three stacked buttons ate half a phone screen. Cancel is
          omitted because the sheet's × and Esc already close it. */}
      <div className="sheet-actions sm:justify-end">
        {existing && (
          <button
            type="button"
            className="btn btn-ghost shrink-0"
            style={{ color: 'var(--rule-red)' }}
            disabled={saving}
            onClick={async () => {
              if (await deleteEntry('expense', existing.id, Math.round(existing.amount * 100))) onDeleted?.();
            }}
          >
            Delete
          </button>
        )}
        {!existing && keepOpenAfterSave && (
          <button
            type="button"
            className="btn btn-ghost shrink-0"
            disabled={!valid || saving}
            onClick={() => submit(true)}
            title="Save and keep this sheet open for the next one"
          >
            ＋ Another
          </button>
        )}
        <button type="submit" className="btn btn-primary flex-1 sm:flex-none" disabled={!valid || saving}>
          {saving ? 'Saving…' : existing ? 'Save changes' : isIncome ? 'Save income' : 'Save expense'}
        </button>
      </div>

    </form>
  );
}
