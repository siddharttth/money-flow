'use client';

import { useEffect, useState } from 'react';
import { api, RequestError } from '@/lib/client';
import { Modal } from './ui';
import { CategoryIcon } from './icons';
import { titleCase } from '@/lib/income-groups';

export type CombineMember = {
  id: string;
  name: string;
  icon: string;
  color: string;
  paymentCount: number;
  lifetimeMinor: number;
};

/**
 * Several sources that are really one — "Salary", "Salary Oct", "Salary Nov"
 * — folded into a single source whose payments are all of theirs.
 *
 * Nothing is lost: each payment keeps its date, amount and note, and moves
 * under the source you keep. Lifetime income and every month's figure come out
 * the same; they simply sit under one heading now.
 */
export function CombineIncomeModal({
  group,
  onClose,
  onDone,
}: {
  group: { base: string; members: CombineMember[] } | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const open = !!group;
  const [keepId, setKeepId] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!group) return;
    /* Keep the one already named plainly, else the one with the most history. */
    const plain = group.members.find((m) => m.name.trim().toLowerCase() === group.base);
    const most = [...group.members].sort((a, b) => b.paymentCount - a.paymentCount)[0];
    setKeepId((plain ?? most).id);
    setName(titleCase(group.base));
    setError(null);
  }, [group]);

  async function combine() {
    if (!group || !keepId || !name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const others = group.members.filter((m) => m.id !== keepId);
      /* One at a time: each is its own small transaction, and a failure stops
         with everything before it already safely moved. */
      for (const m of others) await api.post(`/api/categories/${m.id}/merge`, { intoId: keepId });
      const kept = group.members.find((m) => m.id === keepId)!;
      if (name.trim() !== kept.name) await api.patch(`/api/categories/${keepId}`, { name: name.trim() });
      onDone(`Combined ${group.members.length} sources into ${name.trim()}`);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not combine');
    } finally {
      setBusy(false);
    }
  }

  const total = group?.members.reduce((s, m) => s + m.paymentCount, 0) ?? 0;

  return (
    <Modal open={open} onClose={onClose} title="Combine into one source">
      {group && (
        <div className="space-y-5">
          <p className="muted text-[13px] leading-relaxed">
            These are all the same kind of income. Combining keeps every payment — dates, amounts and notes — and files{' '}
            <strong style={{ color: 'var(--text)' }}>{total}</strong> of them under one source. Your totals do not
            change.
          </p>

          <div>
            <span className="label">Keep</span>
            <ul className="space-y-2" role="radiogroup" aria-label="Source to keep">
              {group.members.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={keepId === m.id}
                    onClick={() => setKeepId(m.id)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors"
                    style={{
                      border: `1px solid ${keepId === m.id ? 'var(--accent)' : 'var(--border)'}`,
                      background: keepId === m.id ? 'var(--accent-soft)' : 'transparent',
                    }}
                  >
                    <CategoryIcon icon={m.icon} color={m.color} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold truncate">{m.name}</span>
                      <span className="block text-[12px] muted">
                        {m.paymentCount} {m.paymentCount === 1 ? 'payment' : 'payments'}
                      </span>
                    </span>
                    <span
                      className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center"
                      style={{ border: '2px solid ' + (keepId === m.id ? 'var(--accent)' : 'var(--border-strong)') }}
                      aria-hidden
                    >
                      {keepId === m.id && <span className="w-2.5 h-2.5 rounded-full" style={{ background: 'var(--accent)' }} />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <label className="label" htmlFor="combname">
              Call it
            </label>
            <input id="combname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          {error && (
            <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          )}

          <div className="sheet-actions justify-end">
            <button className="btn btn-primary flex-1 sm:flex-none" onClick={combine} disabled={busy || !name.trim()}>
              {busy ? 'Combining…' : `Combine ${group.members.length} into ${name.trim() || 'one'}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
