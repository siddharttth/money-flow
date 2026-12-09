'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Person } from '@/lib/types';
import { Modal } from './ui';
import { PersonMark } from './icons';

/*
 * WHO IT WAS WITH — a filter in two steps
 * ---------------------------------------
 * A row of fifteen names is the filter's answer to "which people?" shown before anyone has
 * asked. Here there are two choices on the surface — Everyone, or Choose people — and the
 * names live behind the second, in a sheet with their pictures, where one or many can be
 * ticked and applied together.
 */

const NONE = 'none'; // "Nobody tagged"

export function PeopleFilter({
  people,
  selected,
  onChange,
}: {
  people: Person[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const picked = selected.length > 0;

  const named = selected.filter((id) => id !== NONE).map((id) => people.find((p) => p.id === id)).filter(Boolean) as Person[];
  const label = (() => {
    const parts = [...named.map((p) => p.name), ...(selected.includes(NONE) ? ['Nobody tagged'] : [])];
    if (!parts.length) return 'Choose people';
    if (parts.length <= 2) return parts.join(', ');
    return `${parts[0]}, ${parts[1]} +${parts.length - 2}`;
  })();

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="chip" data-selected={!picked} onClick={() => onChange([])}>
          Everyone
        </button>
        <button
          type="button"
          className="chip pf-choose"
          data-selected={picked}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {named.length > 0 && (
            <span className="pf-stack" aria-hidden>
              {named.slice(0, 3).map((p) => (
                <span key={p.id} className="pf-stack-i">
                  <PersonMark name={p.name} color={p.color} size={22} image={p.image} />
                </span>
              ))}
            </span>
          )}
          <span className="truncate max-w-[16rem]">{label}</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>

      <PeopleSheet
        open={open}
        people={people}
        initial={selected}
        onClose={() => setOpen(false)}
        onApply={(ids) => {
          onChange(ids);
          setOpen(false);
        }}
      />
    </>
  );
}

function PeopleSheet({
  open,
  people,
  initial,
  onClose,
  onApply,
}: {
  open: boolean;
  people: Person[];
  initial: string[];
  onClose: () => void;
  onApply: (ids: string[]) => void;
}) {
  const [draft, setDraft] = useState<string[]>(initial);
  const [q, setQ] = useState('');
  /* Each time the sheet opens it starts from what is applied now. */
  useEffect(() => {
    if (open) {
      setDraft(initial);
      setQ('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset on open only
  }, [open]);

  const ranked = useMemo(
    () =>
      [...people].sort(
        (a, b) => Number(b.isSelf) - Number(a.isSelf) || (b.usageCount ?? 0) - (a.usageCount ?? 0) || a.name.localeCompare(b.name),
      ),
    [people],
  );
  const needle = q.trim().toLowerCase();
  const shown = needle ? ranked.filter((p) => p.name.toLowerCase().includes(needle)) : ranked;
  const toggle = (id: string) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  return (
    <Modal open={open} onClose={onClose} title="Who was it with?">
      <div className="space-y-4">
        <input
          className="input"
          placeholder="Search people"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search people"
        />

        <ul className="pf-list" role="listbox" aria-multiselectable>
          {!needle && (
            <li>
              <Row
                on={draft.includes(NONE)}
                onClick={() => toggle(NONE)}
                mark={
                  <span className="pf-none" aria-hidden>
                    ∅
                  </span>
                }
                name="Nobody tagged"
                hint="Spending with no one against it"
              />
            </li>
          )}
          {shown.map((p) => (
            <li key={p.id}>
              <Row
                on={draft.includes(p.id)}
                onClick={() => toggle(p.id)}
                mark={<PersonMark name={p.name} color={p.color} size={40} image={p.image} />}
                name={p.name}
              />
            </li>
          ))}
          {!shown.length && <li className="muted text-[13px] py-6 text-center">No one called “{q}”.</li>}
        </ul>

        <div className="flex items-center justify-between gap-3 pt-1">
          <button type="button" className="btn btn-ghost" onClick={() => setDraft([])} disabled={!draft.length}>
            Clear
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onApply(draft)}>
            {draft.length ? `Show ${draft.length} ${draft.length === 1 ? 'choice' : 'choices'}` : 'Show everyone'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Row({
  on,
  onClick,
  mark,
  name,
  hint,
}: {
  on: boolean;
  onClick: () => void;
  mark: React.ReactNode;
  name: string;
  hint?: string;
}) {
  return (
    <button type="button" role="option" aria-selected={on} className="pf-row" data-on={on || undefined} onClick={onClick}>
      {mark}
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[14.5px] font-medium truncate">{name}</span>
        {hint && <span className="micro normal-case block mt-0.5">{hint}</span>}
      </span>
      <span className="pf-check" aria-hidden>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7" />
        </svg>
      </span>
    </button>
  );
}
