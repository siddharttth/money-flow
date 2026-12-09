'use client';

import { useEffect, useRef, useState } from 'react';
import { api, RequestError } from '@/lib/client';
import { todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { Modal } from './ui';
import { CategoryIcon } from './icons';
import { PALETTE } from '@/lib/defaults';
import { familyOf } from '@/lib/income-groups';

/**
 * Setting up where your money comes from.
 *
 * This used to be the generic category sheet with a different title on it,
 * which asked for a monthly budget on a salary, offered twenty icons for
 * groceries and cigarettes, and never once asked how much you earn. Someone
 * arriving from "Set up income" wants to type a name and a number.
 *
 * So it asks exactly that. The amount is optional only in the sense that a
 * source can exist before its first payment — but it is right there, first
 * class, and filling it in records the payment as well as creating the source.
 * One sheet, one trip.
 *
 * What it deliberately does not ask for: a budget (a cap on money arriving is
 * meaningless), an icon (there is one sensible answer), or a type (the title
 * already said it).
 */
export type SourceRef = { id: string; name: string; icon?: string; color?: string; image?: string | null };

export function IncomeSourceModal({
  open,
  onClose,
  onDone,
  source,
  existing = [],
  onRecordUnder,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
  /** Set to rename or recolour an existing source (or remove it). */
  source?: SourceRef | null;
  /** The sources that already exist, so a "Salary Jan" can be caught before it is made. */
  existing?: SourceRef[];
  /** Offered when the typed name is really another month of a source that exists. */
  onRecordUnder?: (source: SourceRef) => void;
}) {
  const editing = !!source;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [withPayment, setWithPayment] = useState(false);
  const [color, setColor] = useState(PALETTE[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(source?.name ?? '');
    setAmount('');
    setWithPayment(false);
    setColor(source?.color ?? PALETTE[0]);
    setError(null);
    if (window.matchMedia('(pointer: fine)').matches) {
      setTimeout(() => nameRef.current?.focus(), 80);
    }
  }, [open, source?.id]);

  const value = Number(amount);
  const hasAmount = withPayment && amount.trim() !== '' && Number.isFinite(value) && value > 0;
  const twin = !editing && onRecordUnder ? familyOf(name, existing) : undefined;

  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (source) {
        await api.patch(`/api/categories/${source.id}`, { name: name.trim(), color });
        onDone('Source updated');
        return;
      }
      const category = await api.post<{ id: string }>('/api/categories', {
        name: name.trim(),
        kind: 'income',
        icon: 'cash',
        color,
      });

      if (hasAmount) {
        await api.post('/api/expenses', {
          amount: Math.round(value * 100) / 100,
          categoryId: category.id,
          expenseDate: todayISO(),
          note: null,
          personIds: [],
        });
      }

      onDone(hasAmount ? `${formatINR(Math.round(value * 100))} recorded` : `${name.trim()} added`);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!source || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.del<{ message?: string }>(`/api/categories/${source.id}`);
      onDone(res.message ?? 'Source removed');
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not remove');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${source!.name}` : 'New income source'}>
      <div className="space-y-5">
        {!editing && (
          <p className="muted text-[13px] leading-relaxed">
            A source is a <strong style={{ color: 'var(--text)' }}>kind</strong> of income — Salary, Freelance, Rent. Make
            it once, then add each month's payment under it. No new source each month.
          </p>
        )}

        <div>
          <label className="label" htmlFor="incname">
            {editing ? 'Name' : 'What is it called'}
          </label>
          <input
            id="incname"
            ref={nameRef}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Salary, Freelance, Rent received…"
          />
          {/* "Salary Jan" when "Salary" exists is a payment, not a source. */}
          {twin && (
            <div className="well px-3.5 py-3 mt-3 flex items-center gap-3 flex-wrap">
              <p className="text-[13px] leading-snug flex-1 min-w-[12rem]">
                You already have <strong>{twin.name}</strong>. This looks like a month of it — add it as a payment
                instead.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => onRecordUnder!(twin)}>
                Add under {twin.name}
              </button>
            </div>
          )}
        </div>

        {!editing && (
          <div>
            <button type="button" className="chip" data-selected={withPayment} onClick={() => setWithPayment((v) => !v)}>
              {withPayment ? '✓' : '＋'} Record a first payment too
            </button>
            {withPayment && (
              <div className="relative mt-3">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-2xl muted">₹</span>
                <input
                  id="incamount"
                  className="input text-3xl font-semibold tabular"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="0"
                  aria-label="First payment"
                  style={{ paddingLeft: '2.6rem', paddingTop: '0.9rem', paddingBottom: '0.9rem' }}
                />
              </div>
            )}
          </div>
        )}

        <div>
          <span className="label">Colour</span>
          <div className="flex items-center gap-3">
            <CategoryIcon icon="cash" color={color} size={40} image={source?.image} />
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Colour ${c}`}
                  className="w-7 h-7 rounded-full border-2"
                  style={{ background: c, borderColor: color === c ? 'var(--text)' : 'transparent' }}
                />
              ))}
            </div>
          </div>
        </div>

        {error && (
          <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
            {error}
          </p>
        )}

        <div className="sheet-actions">
          {editing && (
            <button type="button" className="btn btn-ghost shrink-0" style={{ color: 'var(--rule-red)' }} onClick={remove} disabled={busy}>
              Remove
            </button>
          )}
          <button className="btn btn-primary flex-1 sm:flex-none sm:ml-auto" onClick={save} disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : editing ? 'Save' : hasAmount ? `Save and record ${formatINR(Math.round(value * 100))}` : 'Create source'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
