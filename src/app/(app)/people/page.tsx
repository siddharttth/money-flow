'use client';

import { Suspense, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { api, RequestError } from '@/lib/client';
import { currentMonth, monthLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { Person, PersonStat } from '@/lib/types';
import {
  Card,
  EmptyState,
  ErrorState,
  ListSkeleton,
  Modal,
  Segmented,
  SectionHead,
} from '@/components/ui';
import { BalanceHero } from '@/components/people-hero';
import { IouChits, type Chit } from '@/components/people-iou';
import { PeopleOrbit } from '@/components/people-orbit';
import { RemindSheet, type RemindTarget } from '@/components/remind-sheet';
import { daysSince, type PeopleRow } from '@/lib/people-view';
import { LedgerForm } from '@/components/ledger-form';
import { useShell } from '@/components/app-shell';
import { useInspector } from '@/components/inspector';
import { NavIcon, PersonMark } from '@/components/icons';
import { PALETTE } from '@/lib/defaults';
import { useFreshKeys, useJustCleared } from '@/components/motion';

/**
 * People and Peers were two screens for one entity — a contact you spend with
 * and a contact you lend to are the same person. This hub merges them: the
 * month's spending association and the running balance sit on one row, and the
 * row opens one inspector.
 *
 * The two figures are deliberately never added. Spend is "money that left, and
 * this person was there"; balance is "money that is owed". Different things.
 */

type PeerSummary = {
  balances: {
    personId: string;
    name: string;
    color: string;
    balanceMinor: number;
    entryCount: number;
    openSince: string | null;
    lastEntryDate: string | null;
  }[];
  owedToMeMinor: number;
  owedByMeMinor: number;
  netMinor: number;
};

type Filter = 'all' | 'debt' | 'spend';

export default function PeoplePage() {
  return (
    <Suspense
      fallback={
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      }
    >
      <PeopleHub />
    </Suspense>
  );
}

function PeopleHub() {
  const params = useSearchParams();
  const { toast } = useShell();
  const { openPerson } = useInspector();
  const { mutate } = useSWRConfig();

  const [month] = useState(currentMonth());
  const [filter, setFilter] = useState<Filter>('all');
  const [ledgerFor, setLedgerFor] = useState<null | {
    direction: 'out' | 'in';
    personId?: string;
    /** Settling carries the outstanding balance in, and different wording. */
    settleMinor?: number;
    name?: string;
  }>(params.get('settle') ? { direction: 'in', personId: params.get('settle')!, settleMinor: 0 } : null);
  const [addingPerson, setAddingPerson] = useState(false);
  const [remind, setRemind] = useState<RemindTarget | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<null | { id: string; name: string; busy: boolean }>(null);

  const people = useSWR<{ items: Person[] }>('/api/people');
  const stats = useSWR<{ people: PersonStat[]; grandTotalMinor: number }>(`/api/analytics/people?month=${month}`);
  const peers = useSWR<PeerSummary>('/api/ledger');

  /* Everyone, joined: who they are, what you share, what is open, and since when. */
  const everyone: PeopleRow[] = useMemo(() => {
    const spendById = new Map((stats.data?.people ?? []).map((x) => [x.personId, x]));
    const balById = new Map((peers.data?.balances ?? []).map((b) => [b.personId, b]));
    return (people.data?.items ?? []).map((p) => ({
      person: p,
      spendMinor: spendById.get(p.id)?.totalMinor ?? 0,
      count: spendById.get(p.id)?.count ?? 0,
      balanceMinor: balById.get(p.id)?.balanceMinor ?? 0,
      openSince: balById.get(p.id)?.openSince ?? null,
      lastEntryDate: balById.get(p.id)?.lastEntryDate ?? null,
    }));
  }, [people.data, stats.data, peers.data]);

  /* What is open comes first, biggest first; then who you share most with. */
  const rows = useMemo(() => {
    const ordered = [...everyone].sort(
      (a, b) =>
        Number(b.balanceMinor !== 0) - Number(a.balanceMinor !== 0) ||
        Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor) ||
        b.spendMinor - a.spendMinor ||
        a.person.name.localeCompare(b.person.name),
    );
    return filter === 'debt'
      ? ordered.filter((r) => r.balanceMinor !== 0)
      : filter === 'spend'
        ? ordered.filter((r) => r.spendMinor > 0).sort((a, b) => b.spendMinor - a.spendMinor)
        : ordered;
  }, [everyone, filter]);

  /* Stable, so the orbit's layout is only recomputed when the people change. */
  const orbitRows = useMemo(() => rows.filter((r) => !r.person.isSelf), [rows]);

  /* The bill to send them: this person's whole lending ledger as a PDF. */
  async function printBill(row: PeopleRow) {
    if (printingId) return;
    setPrintingId(row.person.id);
    try {
      const [{ downloadLedgerBill }, ledger] = await Promise.all([
        import('@/components/bill-pdf'),
        api.get<{
          outMinor: number;
          inMinor: number;
          balanceMinor: number;
          entries: { id: string; direction: 'out' | 'in'; amountMinor: number; entryDate: string; note: string | null }[];
        }>(`/api/ledger/person/${row.person.id}`),
      ]);
      await downloadLedgerBill({
        name: row.person.name,
        relationship: row.person.relationshipType,
        balanceMinor: ledger.balanceMinor,
        lentMinor: ledger.outMinor,
        borrowedMinor: ledger.inMinor,
        entries: ledger.entries,
      });
    } catch (err) {
      console.error('Print bill failed', err);
      toast('Could not prepare the bill', 'error');
    } finally {
      setPrintingId(null);
    }
  }

  async function removePerson() {
    if (!removing) return;
    setRemoving({ ...removing, busy: true });
    try {
      const res = await api.del<{ message?: string }>(`/api/people/${removing.id}`);
      await refresh();
      toast(res.message ?? 'Removed');
    } catch (e) {
      toast(e instanceof RequestError ? e.message : 'Could not remove that person');
    } finally {
      setRemoving(null);
    }
  }

  async function refresh() {
    await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
  }


  const net = peers.data?.netMinor ?? 0;
  const owedToMe = peers.data?.owedToMeMinor ?? 0;
  const owedByMe = peers.data?.owedByMeMinor ?? 0;

  const counts = {
    all: everyone.length,
    debt: everyone.filter((r) => r.balanceMinor !== 0).length,
    spend: everyone.filter((r) => r.spendMinor > 0).length,
  };
  const openCount = counts.debt;
  const settledCount = everyone.length - openCount;

  const grandSpend = stats.data?.grandTotalMinor ?? 0;
  const topSharer = everyone
    .filter((r) => !r.person.isSelf && r.spendMinor > 0)
    .map((r) => ({ ...r, share: grandSpend > 0 ? r.spendMinor / grandSpend : 0 }))
    .sort((a, b) => b.spendMinor - a.spendMinor)[0];

  /** The balance most worth acting on — largest in absolute terms. */
  const biggestDebt = everyone
    .filter((r) => r.balanceMinor !== 0)
    .sort((a, b) => Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor))[0];

  /*
   * Motion for what you change (motion.tsx): the net card acknowledges a
   * lend, a borrow or a settle-up, and the person it moved washes once. Keyed
   * on balances alone — they are not month-scoped, so stepping the month
   * picker can never flash a row.
   */
  const moved = useFreshKeys(
    everyone.map((r) => `${r.person.id}:${r.balanceMinor}`),
    !!people.data && !!peers.data,
  );
  /* A balance that just reached zero gets its own moment — a green sweep and
     the amount counting off — instead of the ordinary edit wash. */
  const cleared = useJustCleared(
    everyone.map((r) => [r.person.id, r.balanceMinor]),
    !!people.data && !!peers.data && !peers.isValidating,
  );
  const movedPeople = new Set([...moved].map((k) => k.split(':')[0]).filter((id) => !cleared.has(id)));

  /* The two pans of the see-saw, and the chits. */
  const others = everyone.filter((r) => !r.person.isSelf);
  const receivable = others
    .filter((r) => r.balanceMinor > 0)
    .sort((a, b) => b.balanceMinor - a.balanceMinor);
  const payable = others
    .filter((r) => r.balanceMinor < 0)
    .sort((a, b) => a.balanceMinor - b.balanceMinor);
  const me = everyone.find((r) => r.person.isSelf);

  /* A chit that was just settled stays on the page long enough to be stamped. */
  const lastOpen = useRef(new Map<string, PeopleRow>());
  const openChits = [...receivable, ...payable].sort((a, b) => {
    const ar = a.balanceMinor > 0 ? 1 : 0;
    const br = b.balanceMinor > 0 ? 1 : 0;
    if (ar !== br) return br - ar;
    const sa = Math.abs(a.balanceMinor) * (1 + (daysSince(a.openSince) ?? 0) / 30);
    const sb = Math.abs(b.balanceMinor) * (1 + (daysSince(b.openSince) ?? 0) / 30);
    return sb - sa;
  });
  openChits.forEach((r) => lastOpen.current.set(r.person.id, r));
  const chits: Chit[] = [
    ...openChits.map((row) => ({ row })),
    ...[...cleared.keys()]
      .filter((id) => !openChits.some((r) => r.person.id === id) && lastOpen.current.has(id))
      .map((id) => ({ row: lastOpen.current.get(id)!, settled: true })),
  ];

  const settleFor = (r: PeopleRow) =>
    setLedgerFor({
      direction: r.balanceMinor > 0 ? 'in' : 'out',
      personId: r.person.id,
      settleMinor: Math.abs(r.balanceMinor),
      name: r.person.name,
    });
  const remindFor = (r: PeopleRow) =>
    setRemind({
      id: r.person.id,
      name: r.person.name,
      color: r.person.color,
      image: r.person.image,
      amountMinor: r.balanceMinor,
      openSince: r.openSince,
    });
  /* The one action a card or bubble offers: nudge what is owed to you, settle what you owe. */
  const act = (r: PeopleRow) => (r.balanceMinor > 0 ? remindFor(r) : settleFor(r));

  /* After every hook, so an error cannot change how many of them run. */
  if (people.error) return <ErrorState message={people.error.message} onRetry={() => people.mutate()} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="micro">People &amp; ledger</span>
            <span className="w-1 h-1 rounded-full" style={{ background: 'var(--accent)' }} aria-hidden />
            <span className="micro" style={{ color: 'var(--accent)' }}>
              Peer settlements
            </span>
          </div>
          <h1 className="text-[28px] font-bold tracking-tight leading-tight">Who it was with</h1>
          <p className="muted text-[13px] mt-1 max-w-xl">
            Shared spending splits, lending exposure, and what is still owed either way.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start lg:self-auto w-full lg:w-auto">
          <button className="btn btn-primary shrink-0 max-sm:flex-1" onClick={() => setAddingPerson(true)}>
            <NavIcon name="plus" size={15} />
            Add person
          </button>
        </div>
      </div>

      <BalanceHero
        net={net}
        receivable={{ rows: receivable, minor: owedToMe }}
        payable={{ rows: payable, minor: owedByMe }}
        onLend={() => setLedgerFor({ direction: 'out' })}
        onBorrow={() => setLedgerFor({ direction: 'in' })}
      />

      {chits.length > 0 && (
        <section>
          <SectionHead label={`Open IOUs · ${openCount}`} />
          <IouChits chits={chits} onPrint={printBill} printingId={printingId} onSettle={settleFor} onOpen={openPerson} />
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: `All (${counts.all})` },
            { value: 'debt', label: `Owing (${counts.debt})` },
            { value: 'spend', label: `Spending (${counts.spend})` },
          ]}
        />
      </div>

      {!people.data ? (
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title={filter === 'all' ? 'No people yet' : 'Nothing matches this filter'}
            hint={
              filter === 'all'
                ? 'Add the people you spend with, and the ones who owe you, to see both in one place.'
                : 'Try “All”.'
            }
            action={
              filter === 'all' ? (
                <button className="btn btn-primary" onClick={() => setAddingPerson(true)}>
                  Add a person
                </button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <PeopleOrbit rows={orbitRows} me={me} net={net} onOpen={openPerson} onAct={act} />
      )}

      <Card className="!p-4">
        <p className="muted text-[12px] leading-relaxed">
          <strong style={{ color: 'var(--text)' }}>Ledger isolation.</strong> Shared spend is your own share — an
          ₹800 dinner split two ways records ₹400 against each, so the column adds up to the month rather than
          multiplying it. Lending never mixes with it: a loan is money that is still yours.
        </p>
      </Card>

      <RemindSheet
        target={remind}
        onClose={() => setRemind(null)}
        onSettle={(t) => {
          setRemind(null);
          setLedgerFor({ direction: 'in', personId: t.id, settleMinor: t.amountMinor, name: t.name });
        }}
      />

      <Modal
        open={!!ledgerFor}
        onClose={() => setLedgerFor(null)}
        title={
          ledgerFor?.settleMinor !== undefined
            ? `Settle up${ledgerFor.name ? ` with ${ledgerFor.name}` : ''}`
            : ledgerFor?.direction === 'in'
              ? 'I borrowed'
              : 'I lent'
        }
      >
        {ledgerFor && (
          <LedgerForm
            key={`${ledgerFor.direction}-${ledgerFor.personId ?? 'any'}`}
            defaultDirection={ledgerFor.direction}
            lockedPersonId={ledgerFor.personId}
            /* Settling means paying the balance off, so the balance is the
               amount — pre-filled, and still editable for a part payment. */
            defaultAmount={ledgerFor.settleMinor ? ledgerFor.settleMinor / 100 : undefined}
            intent={ledgerFor.settleMinor !== undefined ? 'settle' : 'record'}
            onSaved={() => {
              setLedgerFor(null);
              refresh();
              toast(ledgerFor.settleMinor !== undefined ? 'Settled up' : 'Ledger updated');
            }}
          />
        )}
      </Modal>

      <Modal open={!!removing} onClose={() => setRemoving(null)} title="Remove person">
        {removing && (
          <div className="space-y-4">
            <p className="text-[14px] leading-relaxed">
              Remove <strong>{removing.name}</strong> from your people?
            </p>
            <p className="muted text-[12.5px] leading-relaxed">
              If they appear on past entries they are hidden, not erased, so your totals stay the same. If
              they have nothing attached they are deleted. Anyone with an open balance has to be settled first.
            </p>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setRemoving(null)} disabled={removing.busy}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                style={{ background: 'var(--rule-red)', borderColor: 'var(--rule-red)' }}
                onClick={removePerson}
                disabled={removing.busy}
              >
                {removing.busy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <PersonModal
        open={addingPerson}
        onClose={() => setAddingPerson(false)}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setAddingPerson(false);
        }}
      />
    </div>
  );
}

const RELATIONSHIPS = ['family', 'friend', 'other'] as const;

function PersonModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState('');
  const [relationshipType, setRelationshipType] = useState<string>('friend');
  const [color, setColor] = useState(PALETTE[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/api/people', { name, relationshipType, color });
      setName('');
      onDone('Person added');
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add person">
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="pname">
            Name
          </label>
          <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div>
          <span className="label">Relationship</span>
          <div className="flex flex-wrap gap-2">
            {RELATIONSHIPS.map((r) => (
              <button
                key={r}
                className="chip capitalize"
                data-selected={relationshipType === r}
                onClick={() => setRelationshipType(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="label">Colour</span>
          <div className="flex items-center gap-3">
            <PersonMark name={name || '?'} color={color} size={40} />
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  onClick={() => setColor(c)}
                  aria-label={`Colour ${c}`}
                  className="w-7 h-7 rounded-full border-2"
                  style={{ background: c, borderColor: color === c ? 'var(--text)' : 'transparent' }}
                />
              ))}
            </div>
          </div>
        </div>
        {error && (
          <p className="text-sm" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button className="btn btn-primary" onClick={save} disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Add person'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
