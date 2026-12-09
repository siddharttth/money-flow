'use client';

import { useEffect, useRef, useState } from 'react';
import { api, RequestError } from '@/lib/client';
import { todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { Modal } from './ui';
import { CategoryIcon } from './icons';
import { Calendar, isoAddDays } from './calendar';
import { useDeleteEntry } from './use-delete-entry';

export type PaymentTarget = {
  /** The income source the money is filed under. */
  source: { id: string; name: string; icon: string; color: string; image?: string | null };
  /** Set to edit an existing payment; absent to record a new one. */
  payment?: { id: string; amountMinor: number; date: string; note: string | null };
  /** What a new payment starts as — the source's usual figure, and the month being looked at. */
  suggestMinor?: number;
  defaultDate?: string;
};

/**
 * One payment, under one source. This is the thing the Income page was
 * missing: the source already exists (Salary), so recording a month's pay is
 * an amount and a date — not a new source with a new name every time.
 */
export function IncomePaymentSheet({
  target,
  onClose,
  onDone,
}: {
  target: PaymentTarget | null;
  onClose: () => void;
  /** An empty message means "nothing to announce" — the delete toast already speaks. */
  onDone: (message: string) => void;
}) {
  const open = !!target;
  const deleteEntry = useDeleteEntry();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [calOpen, setCalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const identity = target ? `${target.source.id}:${target.payment?.id ?? 'new'}` : '';
  const [seen, setSeen] = useState('');
  if (open && seen !== identity) {
    setSeen(identity);
    const p = target!.payment;
    setAmount(p ? String(p.amountMinor / 100) : target!.suggestMinor ? String(target!.suggestMinor / 100) : '');
    setDate(p?.date ?? target!.defaultDate ?? todayISO());
    setNote(p?.note ?? '');
    setCalOpen(false);
    setError(null);
  }

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      amountRef.current?.focus();
      amountRef.current?.select();
    }, 120);
    return () => clearTimeout(t);
  }, [open, identity]);

  const value = Number(amount);
  const valid = amount !== '' && Number.isFinite(value) && value > 0;
  const minor = Math.round(value * 100) || 0;
  const editing = !!target?.payment;

  const label =
    date === todayISO()
      ? 'Today'
      : date === isoAddDays(todayISO(), -1)
        ? 'Yesterday'
        : new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  async function save() {
    if (!target || !valid || busy) return;
    setBusy(true);
    setError(null);
    const payload = {
      amount: Math.round(value * 100) / 100,
      categoryId: target.source.id,
      expenseDate: date,
      note: note.trim() || null,
      personIds: [] as string[],
    };
    try {
      if (target.payment) await api.patch(`/api/expenses/${target.payment.id}`, payload);
      else await api.post('/api/expenses', payload);
      onDone(editing ? 'Payment updated' : `${formatINR(minor)} recorded under ${target.source.name}`);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit payment' : 'Money received'}>
      {target && (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex items-center gap-3">
            <CategoryIcon icon={target.source.icon} color={target.source.color} size={40} image={target.source.image} />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold truncate">{target.source.name}</p>
              <p className="muted text-[12.5px]">
                {editing ? 'Change this payment' : 'Add to this source — no new source needed'}
              </p>
            </div>
          </div>

          <div>
            <div className="qa-amount">
              <span className="qa-rupee" data-on={valid || undefined}>
                ₹
              </span>
              <input
                ref={amountRef}
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))}
                inputMode="decimal"
                placeholder="0"
                autoComplete="off"
                aria-label="Amount received"
                className="qa-amount-input"
                size={Math.max(1, amount.length || 1)}
              />
            </div>
            {!editing && target.suggestMinor ? (
              <p className="text-center muted text-[12px] mt-1.5">
                Usually <span className="num">{formatINR(target.suggestMinor)}</span> a month
              </p>
            ) : null}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <button type="button" className="chip" data-selected={date === todayISO()} onClick={() => { setDate(todayISO()); setCalOpen(false); }}>
                Today
              </button>
              <button
                type="button"
                className="chip"
                data-selected={calOpen || date !== todayISO()}
                aria-expanded={calOpen}
                onClick={() => setCalOpen((o) => !o)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4" />
                </svg>
                {date === todayISO() ? 'Another date' : label}
              </button>
            </div>
            {calOpen && (
              <Calendar
                value={date}
                onPick={(iso) => {
                  setDate(iso);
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

          {error && (
            <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="sheet-actions">
            {editing && target.payment && (
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                style={{ color: 'var(--rule-red)' }}
                disabled={busy}
                onClick={async () => {
                  if (await deleteEntry('expense', target.payment!.id, target.payment!.amountMinor)) onDone('');
                }}
              >
                Delete
              </button>
            )}
            <button type="submit" className="btn btn-primary flex-1" style={{ height: '3rem' }} disabled={!valid || busy}>
              {busy ? 'Saving…' : editing ? 'Save changes' : `Add ${valid ? formatINR(minor) : 'payment'}`}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
