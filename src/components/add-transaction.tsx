'use client';

import { useSWRConfig } from 'swr';
import type { Expense } from '@/lib/types';
import { ExpenseForm } from './expense-form';
import { QuickAdd } from './quick-add';

export type TxMode = 'expense' | 'income' | 'lent' | 'borrowed';

/**
 * The single "add" surface. One segmented control picks the kind, then the
 * matching form renders — and that control is the ONLY place the direction is
 * chosen. The ledger form used to ask again in its own words ("I gave / I
 * got"), which meant two controls, two vocabularies and one confused user.
 *
 * Editing an existing expense skips the control: a saved expense cannot be
 * reclassified into a loan.
 */
export function AddTransaction({
  existing,
  onSaved,
  onDeleted,
  goal,
}: {
  existing?: Expense;
  onSaved: (message: string, keepOpen: boolean) => void;
  onDeleted?: () => void;
  goal?: { id: string; name: string; withdraw?: boolean; savedMinor?: number };
}) {
  const { mutate } = useSWRConfig();

  const refresh = () => mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });

  /* Editing keeps the full form: every field at once is what you want when
     fixing one. A new entry gets the stepped flow. */
  if (existing) {
    return (
      <ExpenseForm
        existing={existing}
        onSaved={() => {
          refresh();
          onSaved('Expense updated', false);
        }}
        onDeleted={onDeleted}
      />
    );
  }

  return <QuickAdd onSaved={onSaved} goal={goal} />;
}
