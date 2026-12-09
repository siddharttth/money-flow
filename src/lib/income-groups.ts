/*
 * "Salary Oct", "Salary Nov" and "salary" are one source filed four times.
 * That happens because the only way to record a month's pay used to be to
 * create a source for it. This finds those families by their name, once the
 * month and year words are taken off, so the page can offer to fold them into
 * one — and so a new source typed as "Salary Jan" can be caught before it is
 * created.
 */

const MONTH =
  /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/gi;
const YEAR = /\b(19|20)\d{2}\b|['’]\d{2}\b/g;

/** A name with its month and year words removed, lower-cased. '' if nothing is left. */
export function incomeBase(name: string): string {
  return name
    .replace(MONTH, ' ')
    .replace(YEAR, ' ')
    .replace(/[-–—_·.,()/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export type NamedSource = { id: string; name: string };

/** Families of two or more sources that share a base name (at least three letters). */
export function findFamilies<T extends NamedSource>(sources: T[]): { base: string; members: T[] }[] {
  const by = new Map<string, T[]>();
  for (const s of sources) {
    const base = incomeBase(s.name);
    if (base.length < 3) continue;
    by.set(base, [...(by.get(base) ?? []), s]);
  }
  return [...by.entries()].filter(([, m]) => m.length >= 2).map(([base, members]) => ({ base, members }));
}

/** The existing source a freshly typed name is really a month of, if any. */
export function familyOf<T extends NamedSource>(name: string, sources: T[]): T | undefined {
  const base = incomeBase(name);
  if (base.length < 3) return undefined;
  return sources.find((s) => incomeBase(s.name) === base);
}

export const titleCase = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
