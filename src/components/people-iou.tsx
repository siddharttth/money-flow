'use client';

import { dayLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { ageLabel, daysSince, heatOf, type PeopleRow } from '@/lib/people-view';
import { PersonMark } from './icons';

/*
 * IOU CHITS
 * ---------
 * An open balance is a debt, and a debt used to be a slip of paper. Each one is
 * a chit with a name, an amount and how long it has been open; the stub tears
 * off into the one action it needs: print it as a bill to send to them, or mark
 * it paid. Settle one and it is stamped SETTLED, then slides away.
 */

export type Chit = { row: PeopleRow; settled?: boolean };

export function IouChits({
  chits,
  onPrint,
  printingId,
  onSettle,
  onOpen,
}: {
  chits: Chit[];
  /** A chit is a bill: this makes the PDF to send to them. */
  onPrint: (row: PeopleRow) => void;
  printingId: string | null;
  onSettle: (row: PeopleRow) => void;
  onOpen: (id: string) => void;
}) {
  if (!chits.length) return null;
  return (
    <div className="chits scroll-x" role="list" aria-label="Open balances">
      {chits.map((c, i) => (
        <ChitCard
          key={c.row.person.id}
          chit={c}
          index={i}
          onPrint={onPrint}
          printing={printingId === c.row.person.id}
          onSettle={onSettle}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

function ChitCard({
  chit,
  index,
  onPrint,
  printing,
  onSettle,
  onOpen,
}: {
  chit: Chit;
  index: number;
  onPrint: (row: PeopleRow) => void;
  printing: boolean;
  onSettle: (row: PeopleRow) => void;
  onOpen: (id: string) => void;
}) {
  const { row, settled } = chit;
  const { person, balanceMinor, openSince } = row;
  const owed = balanceMinor > 0;
  const days = daysSince(openSince);
  const heat = heatOf(days);
  const shown = Math.abs(balanceMinor);

  return (
    <div
      className={`chit ${settled ? 'chit-gone' : 'row-in'}`}
      role="listitem"
      data-owed={owed || undefined}
      data-heat={owed ? heat : undefined}
      style={{ ['--i' as string]: index }}
    >
      {/* Everything above the dotted line is one tap target: it opens the person. */}
      <div
        className="chit-body"
        role="button"
        tabIndex={settled ? -1 : 0}
        aria-label={`Open ${person.name}`}
        onClick={() => !settled && onOpen(person.id)}
        onKeyDown={(e) => {
          if (!settled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onOpen(person.id);
          }
        }}
      >
        <div className="flex items-center justify-between">
          <span className="chit-micro">IOU</span>
          {days != null && !settled && (
            <span className="chit-age" data-heat={heat}>
              {days === 0 ? 'new' : ageLabel(days)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 mt-3 min-w-0 w-full">
          <PersonMark name={person.name} color={person.color} size={38} state={owed ? 'credit' : 'debit'} image={person.image} />
          <span className="min-w-0">
            <span className="block text-[14.5px] font-semibold truncate">{person.name}</span>
            <span className="block text-[12px] chit-muted">{owed ? 'owes you' : 'you owe'}</span>
          </span>
        </div>

        <p className="num text-[30px] font-semibold tracking-tight leading-none mt-4" style={{ color: owed ? 'var(--chit-green)' : 'var(--chit-red)' }}>
          {formatINR(shown)}
        </p>
        <p className="text-[12px] chit-muted mt-1.5">{openSince ? `since ${dayLabel(openSince)}` : 'open'}</p>

        {settled && (
          <span className="chit-stamp" aria-hidden>
            Settled
          </span>
        )}
      </div>

      <div className="chit-stub">
        <button
          type="button"
          className="chit-btn chit-btn-primary"
          onClick={() => onPrint(row)}
          disabled={settled || printing}
          aria-busy={printing}
        >
          {printing ? 'Preparing…' : 'Print bill'}
        </button>
        {/* What is owed to you is marked paid; what you owe is settled up. */}
        <button type="button" className="chit-btn" onClick={() => onSettle(row)} disabled={settled}>
          {owed ? 'Paid' : 'Settle up'}
        </button>
      </div>
    </div>
  );
}
