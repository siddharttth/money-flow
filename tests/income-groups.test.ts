import { describe, expect, it } from 'vitest';
import { familyOf, findFamilies, incomeBase } from '@/lib/income-groups';

const src = (id: string, name: string) => ({ id, name });

describe('incomeBase', () => {
  it('strips month and year words', () => {
    expect(incomeBase('Salary Oct')).toBe('salary');
    expect(incomeBase('Salary December 2026')).toBe('salary');
    expect(incomeBase("salary Nov '26")).toBe('salary');
    expect(incomeBase('Freelance - Mar')).toBe('freelance');
  });
  it('leaves other names alone, and whole words that merely contain a month', () => {
    expect(incomeBase('rollover')).toBe('rollover');
    expect(incomeBase('Mayank pay')).toBe('mayank pay');
  });
  it('gives nothing for a name that is only a month', () => {
    expect(incomeBase('Dec')).toBe('');
  });
});

describe('findFamilies', () => {
  it('groups the monthly copies of one source', () => {
    const all = [src('1', 'salary'), src('2', 'Salary Oct'), src('3', 'Salary Nov'), src('4', 'rollover')];
    const fam = findFamilies(all);
    expect(fam).toHaveLength(1);
    expect(fam[0].base).toBe('salary');
    expect(fam[0].members.map((m) => m.id)).toEqual(['1', '2', '3']);
  });
  it('finds nothing when every source is distinct', () => {
    expect(findFamilies([src('1', 'Salary'), src('2', 'Freelance')])).toEqual([]);
  });
});

describe('familyOf', () => {
  it('recognises a new name as a month of an existing source', () => {
    expect(familyOf('Salary Jan', [src('1', 'Salary'), src('2', 'Freelance')])?.id).toBe('1');
    expect(familyOf('Bonus', [src('1', 'Salary')])).toBeUndefined();
  });
});
