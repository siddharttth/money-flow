'use client';

import { useSWRConfig } from 'swr';
import { api } from '@/lib/client';
import { formatINR } from '@/lib/money';
import { useShell } from './app-shell';

/**
 * Deleting one entry, from wherever its edit sheet is open. Shows an Undo, and
 * resolves false when the server refused so the sheet can stay open.
 */
export function useDeleteEntry() {
  const { mutate } = useSWRConfig();
  const { toast } = useShell();
  const refresh = () => mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });

  return async (kind: 'expense' | 'ledger', id: string, amountMinor: number): Promise<boolean> => {
    const base = `/api/${kind === 'expense' ? 'expenses' : 'ledger'}/${id}`;
    try {
      await api.del(base);
      await refresh();
      toast(`Deleted ${formatINR(amountMinor)}`, 'success', {
        label: 'Undo',
        onClick: async () => {
          await api.post(`${base}/restore`);
          await refresh();
          toast('Restored');
        },
      });
      return true;
    } catch {
      toast('Could not delete', 'error');
      return false;
    }
  };
}
