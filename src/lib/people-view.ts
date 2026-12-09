import type { Person } from './types';
import { todayISO } from './dates';

/** One person with everything the People page shows about them, joined. */
export type PeopleRow = {
  person: Person;
  spendMinor: number;
  count: number;
  /** Positive: they owe you. Negative: you owe them. */
  balanceMinor: number;
  /** When the current open balance began; null when settled. */
  openSince: string | null;
  lastEntryDate: string | null;
};

export type BalanceState = 'credit' | 'debit' | 'settled';

export const stateOf = (balanceMinor: number): BalanceState =>
  balanceMinor > 0 ? 'credit' : balanceMinor < 0 ? 'debit' : 'settled';

/** Whole days between an ISO date and today, never negative. */
export function daysSince(iso: string | null, today = todayISO()): number | null {
  if (!iso) return null;
  const a = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** "today", "3 days", "6 weeks", "4 months" — how long a balance has been open. */
export function ageLabel(days: number | null): string {
  if (days == null) return '';
  if (days === 0) return 'today';
  if (days === 1) return '1 day';
  if (days < 14) return `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  return `${Math.round(days / 30)} months`;
}

/** How worried to look: nothing under two weeks, amber to about six, then red. */
export function heatOf(days: number | null): 'fresh' | 'warm' | 'hot' {
  if (days == null || days < 14) return 'fresh';
  return days < 45 ? 'warm' : 'hot';
}

/** The message a reminder starts with, in three tones. */
export type RemindTone = 'friendly' | 'direct' | 'playful';
export function remindMessage(
  tone: RemindTone,
  p: { name: string; amountLabel: string; sinceLabel: string | null; days: number | null },
): string {
  const first = p.name.split(' ')[0];
  const since = p.sinceLabel ? ` from ${p.sinceLabel}` : '';
  switch (tone) {
    case 'direct':
      return `Hi ${first}, following up on the ${p.amountLabel}${since}${p.days != null && p.days > 0 ? ` (${ageLabel(p.days)} now)` : ''}. Could you send it across this week? Thanks.`;
    case 'playful':
      return `Hey ${first}! The ${p.amountLabel}${since} is still on my books, and it's starting to miss you. Whenever you're ready!`;
    default:
      return `Hey ${first}, just a gentle reminder about the ${p.amountLabel}${since}. Whenever you get a chance. Thanks!`;
  }
}

/* ---- a person's ledger, read back as a story ---- */

export type LedgerLite = { id: string; direction: 'out' | 'in'; amountMinor: number; entryDate: string };

/**
 * The balance after each entry, oldest first. The input is newest first — the
 * order the panel holds them in — so it is reversed before walking, which keeps
 * same-day entries in the order they were recorded.
 */
export function runningBalances(newestFirst: LedgerLite[]): { id: string; entryDate: string; balanceMinor: number }[] {
  let running = 0;
  return [...newestFirst].reverse().map((e) => {
    running += e.direction === 'out' ? e.amountMinor : -e.amountMinor;
    return { id: e.id, entryDate: e.entryDate, balanceMinor: running };
  });
}

/** The date the current open balance began, from the same entries (newest first); null when settled. */
export function openSinceOf(newestFirst: LedgerLite[]): string | null {
  let running = 0;
  let since: string | null = null;
  for (const e of [...newestFirst].reverse()) {
    const before = running;
    running += e.direction === 'out' ? e.amountMinor : -e.amountMinor;
    if (running === 0) since = null;
    else if (before === 0 || Math.sign(before) !== Math.sign(running)) since = e.entryDate;
  }
  return since;
}
