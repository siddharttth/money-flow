import { describe, expect, it } from 'vitest';
import { ageLabel, daysSince, heatOf, remindMessage, stateOf } from '@/lib/people-view';

describe('daysSince / ageLabel / heatOf', () => {
  it('counts whole days to a given today', () => {
    expect(daysSince('2026-10-24', '2026-12-10')).toBe(47);
    expect(daysSince('2026-12-10', '2026-12-10')).toBe(0);
    expect(daysSince(null)).toBeNull();
  });
  it('words an age at a readable scale', () => {
    expect(ageLabel(0)).toBe('today');
    expect(ageLabel(1)).toBe('1 day');
    expect(ageLabel(9)).toBe('9 days');
    expect(ageLabel(47)).toBe('7 weeks');
    expect(ageLabel(130)).toBe('4 months');
  });
  it('warms up with age', () => {
    expect(heatOf(3)).toBe('fresh');
    expect(heatOf(20)).toBe('warm');
    expect(heatOf(60)).toBe('hot');
  });
});

describe('stateOf', () => {
  it('reads the sign of a balance', () => {
    expect(stateOf(100)).toBe('credit');
    expect(stateOf(-100)).toBe('debit');
    expect(stateOf(0)).toBe('settled');
  });
});

describe('remindMessage', () => {
  const p = { name: 'Sid Chakrabarty', amountLabel: '₹31,000', sinceLabel: '24 Oct', days: 47 };
  it('addresses the first name and states the amount in every tone', () => {
    for (const tone of ['friendly', 'direct', 'playful'] as const) {
      const m = remindMessage(tone, p);
      expect(m).toContain('Sid');
      expect(m).not.toContain('Chakrabarty');
      expect(m).toContain('₹31,000');
    }
  });
  it('mentions how long it has been only when it is direct', () => {
    expect(remindMessage('direct', p)).toContain('7 weeks');
    expect(remindMessage('friendly', p)).not.toContain('weeks');
  });
});

import { openSinceOf, runningBalances } from '@/lib/people-view';

describe('a person\'s ledger as a story', () => {
  /* newest first, as the panel holds them */
  const e = (id: string, direction: 'out' | 'in', amountMinor: number, entryDate: string) => ({ id, direction, amountMinor, entryDate });

  it('walks the balance oldest first', () => {
    const list = [e('c', 'in', 300, '2026-10-01'), e('b', 'out', 500, '2026-09-10'), e('a', 'out', 200, '2026-09-01')];
    expect(runningBalances(list).map((r) => r.balanceMinor)).toEqual([200, 700, 400]);
  });

  it('dates an open balance from the entry that opened it', () => {
    const list = [e('b', 'out', 500, '2026-09-10'), e('a', 'out', 200, '2026-09-01')];
    expect(openSinceOf(list)).toBe('2026-09-01');
  });

  it('is null once settled, and restarts after a reopening', () => {
    const settled = [e('b', 'in', 200, '2026-09-10'), e('a', 'out', 200, '2026-09-01')];
    expect(openSinceOf(settled)).toBeNull();
    const reopened = [e('c', 'out', 90, '2026-11-01'), ...settled];
    expect(openSinceOf(reopened)).toBe('2026-11-01');
  });

  it('copes with nothing', () => {
    expect(runningBalances([])).toEqual([]);
    expect(openSinceOf([])).toBeNull();
  });
});
