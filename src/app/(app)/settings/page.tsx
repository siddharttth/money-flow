'use client';

import { clearPersistedCache } from '@/components/providers';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { api, RequestError } from '@/lib/client';
import type { Category, Person } from '@/lib/types';
import { EmptyState, ListSkeleton, Modal, PageHeader } from '@/components/ui';
import { useShell } from '@/components/app-shell';
import { CategoryIcon, Icon, ICON_KEYS, PersonMark, resolveIcon } from '@/components/icons';
import { PALETTE } from '@/lib/defaults';
import { ImagePicker } from '@/components/image-upload';
import { IncomeSourceModal } from '@/components/income-source-modal';
import { UserAvatar } from '@/components/user-avatar';
import { GoalModal } from '@/components/goal-modal';

type CategoryRow = Category & {
  monthlyBudgetMinor: number | null;
  targetMinor: number | null;
  targetDate: string | null;
};

type ThemeChoice = 'light' | 'dark';
type PersonRow = Person & { isSelf?: boolean; relationshipType?: string };

const RELATIONSHIPS = ['family', 'friend', 'other'] as const;

/**
 * Settings, redesigned as two columns on a laptop. Left: you — your account,
 * how the app looks, your data, and signing out. Right: the two lists you
 * actually maintain, categories and people, each with add and remove.
 * Income has its own page and is not repeated here.
 */
export default function SettingsPage() {
  const { toast } = useShell();
  const { mutate } = useSWRConfig();
  const [theme, setTheme] = useState<ThemeChoice>('dark');
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [creating, setCreating] = useState<null | 'expense' | 'income' | 'investment' | 'goal'>(null);
  const [addingPerson, setAddingPerson] = useState(false);
  const [editingPerson, setEditingPerson] = useState<PersonRow | null>(null);
  const [allCats, setAllCats] = useState(false);
  const [allPeople, setAllPeople] = useState(false);
  const [removing, setRemoving] = useState<null | { type: 'category' | 'person'; id: string; name: string; busy: boolean }>(null);

  const me = useSWR<{ user: { name: string; email: string; currency: string } }>('/api/auth/me');
  const cats = useSWR<{ items: CategoryRow[] }>('/api/categories?includeInactive=true');
  const people = useSWR<{ items: PersonRow[] }>('/api/people');

  /* Income sources live on the Income page. */
  const active = (cats.data?.items ?? []).filter((c) => c.isActive && c.kind !== 'income');
  const crew = (people.data?.items ?? []).filter((p) => p.isActive !== false);

  useEffect(() => {
    try {
      setTheme((localStorage.getItem('mf-theme') as ThemeChoice) ?? 'dark');
    } catch {
      /* storage unavailable */
    }
  }, []);

  /* Links elsewhere in the app arrive here with ?add=… to open a sheet ready.
     Read from the URL directly rather than useSearchParams, which would need a
     Suspense boundary for one query string. */
  useEffect(() => {
    const add = new URLSearchParams(window.location.search).get('add');
    if (add === 'income' || add === 'goal' || add === 'investment' || add === 'expense') {
      setCreating(add);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  function applyTheme(next: ThemeChoice) {
    setTheme(next);
    try {
      localStorage.setItem('mf-theme', next);
      document.documentElement.setAttribute('data-theme', next);
    } catch {
      /* ignore */
    }
  }

  async function refresh() {
    await mutate((k) => typeof k === 'string' && k.startsWith('/api/'), undefined, { revalidate: true });
  }

  async function confirmRemove() {
    if (!removing) return;
    setRemoving({ ...removing, busy: true });
    try {
      const res = await api.del<{ message?: string }>(
        removing.type === 'category' ? `/api/categories/${removing.id}` : `/api/people/${removing.id}`,
      );
      await refresh();
      toast(res.message ?? 'Removed');
    } catch (e) {
      toast(e instanceof RequestError ? e.message : 'Could not remove that', 'error');
    } finally {
      setRemoving(null);
    }
  }

  async function signOut() {
    await api.post('/api/auth/logout');
    clearPersistedCache();
    window.location.href = '/login';
  }

  const name = me.data?.user.name ?? '';

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Settings" title="Preferences" />

      <div className="grid gap-6 lg:grid-cols-[minmax(320px,400px)_minmax(0,1fr)] lg:items-start xl:gap-10">
        {/* ---------- You ----------
            On a laptop these four share one screen: the column is as tall as
            the space under the title, Data takes whatever is left over and
            spreads its rows evenly, and nothing scrolls. On a phone they just
            stack. */}
        <div className="flex flex-col gap-3 lg:h-[calc(100dvh-18.75rem)] lg:min-h-[36rem]">
          <Panel title="Account" index={0} compact className="shrink-0">
            <div className="flex items-center gap-4 px-5 pb-4">
              <UserAvatar name={name || '·'} size={56} />
              <div className="min-w-0">
                <p className="text-[16px] font-semibold truncate leading-tight">{name || '—'}</p>
                <p className="muted text-[13px] truncate">{me.data?.user.email ?? '—'}</p>
                <span className="num inline-block mt-1 text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
                  ₹ {me.data?.user.currency ?? 'INR'}
                </span>
              </div>
            </div>
          </Panel>

          <Panel title="Data" index={1} compact className="flex flex-col lg:flex-1 lg:min-h-0">
            <div className="flex flex-col lg:flex-1 lg:justify-evenly pb-1.5">
              <ActionRow
                compact
                label="Import a sheet"
                hint="Bring in an existing spreadsheet"
                icon="M12 4v11M7 10l5 5 5-5M5 20h14"
                href="/settings/import"
              />
              <ActionRow
                compact
                label="Export to a spreadsheet"
                hint="A workbook with a tab per month"
                icon="M12 15V4M7 9l5-5 5 5M5 20h14"
                onClick={() => {
                  window.location.href = '/api/export';
                  toast('Building your workbook…');
                }}
              />
              <ActionRow
                compact
                label="Export as CSV"
                hint="Flat rows, re-importable"
                icon="M5 4h10l4 4v12H5zM14 4v5h5M8 14h8M8 17h5"
                onClick={() => {
                  window.location.href = '/api/export?format=csv';
                  toast('Preparing the CSV…');
                }}
              />
            </div>
          </Panel>

          <Panel title="Appearance" index={2} compact bare className="shrink-0">
            <div className="pb-1">
              <div className="theme-switch" role="radiogroup" aria-label="Theme" data-value={theme}>
                <span className="theme-thumb" aria-hidden />
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={theme === t.value}
                    className="theme-opt"
                    data-active={theme === t.value || undefined}
                    onClick={() => applyTheme(t.value)}
                    title={t.hint}
                  >
                    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      {t.value === 'light' ? (
                        <>
                          <circle cx="12" cy="12" r="4" />
                          <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
                        </>
                      ) : (
                        <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
                      )}
                    </svg>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Session" index={3} compact bare className="shrink-0">
            <div className="rounded-2xl overflow-hidden -mx-1">
              <ActionRow
                compact
                label="Sign out"
                hint="You will need to sign in again"
                icon="M10 5H5v14h5M14 8l4 4-4 4M18 12H9"
                tone="var(--rule-red)"
                onClick={signOut}
              />
            </div>
          </Panel>
        </div>

        {/* ---------- What you track ---------- */}
        <div className="min-w-0 flex flex-col gap-6 lg:gap-3 lg:h-[calc(100dvh-18.75rem)] lg:min-h-[36rem]">
          <Panel
            title="Categories"
            count={active.length}
            index={1}
            compact
            className="flex flex-col lg:flex-1 lg:min-h-0"
            action={
              <button className="pill-add" onClick={() => setCreating('expense')}>
                + Add
              </button>
            }
          >
            {!cats.data ? (
              <div className="px-5 pb-5">
                <ListSkeleton rows={5} />
              </div>
            ) : active.length === 0 ? (
              <EmptyState title="No categories" hint="Add one to start tracking." />
            ) : (
              <ul className={`pb-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto ${allCats ? '' : 'lg:flex lg:flex-col lg:justify-evenly'}`}>
                {(allCats ? active : active.slice(0, 3)).map((c) => (
                  <ManageRow
                    compact
                    key={c.id}
                    lead={<CategoryIcon icon={c.icon} color={c.color} size={40} image={c.image} />}
                    title={c.name}
                    sub={c.kind === 'investment' ? 'Investment · kept out of spending' : c.monthlyBudgetMinor ? `Budget ₹${(c.monthlyBudgetMinor / 100).toLocaleString('en-IN')} / month` : 'Spending'}
                    onOpen={() => setEditing(c)}
                    onRemove={() => setRemoving({ type: 'category', id: c.id, name: c.name, busy: false })}
                    removeLabel={`Remove ${c.name}`}
                  />
                ))}
              </ul>
            )}
            {active.length > 3 && (
              <button type="button" className="see-all w-full shrink-0" onClick={() => setAllCats((v) => !v)}>
                {allCats ? 'Show less' : `See all ${active.length}`}
              </button>
            )}
          </Panel>

          <Panel
            title="People"
            count={crew.length}
            index={2}
            compact
            className="flex flex-col lg:flex-1 lg:min-h-0"
            action={
              <button className="pill-add" onClick={() => setAddingPerson(true)}>
                + Add
              </button>
            }
          >
            {!people.data ? (
              <div className="px-5 pb-5">
                <ListSkeleton rows={4} />
              </div>
            ) : crew.length === 0 ? (
              <EmptyState title="No people yet" hint="Add someone to split or lend with." />
            ) : (
              <ul className={`pb-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto ${allPeople ? '' : 'lg:flex lg:flex-col lg:justify-evenly'}`}>
                {(allPeople ? crew : crew.slice(0, 3)).map((p) => (
                  <ManageRow
                    compact
                    key={p.id}
                    lead={<PersonMark name={p.name} color={p.color} size={40} image={p.image} />}
                    title={p.name}
                    sub={p.isSelf ? 'You' : p.relationshipType ? p.relationshipType[0].toUpperCase() + p.relationshipType.slice(1) : 'Person'}
                    onOpen={() => setEditingPerson(p)}
                    onRemove={p.isSelf ? undefined : () => setRemoving({ type: 'person', id: p.id, name: p.name, busy: false })}
                    removeLabel={`Remove ${p.name}`}
                  />
                ))}
              </ul>
            )}
            {crew.length > 3 && (
              <button type="button" className="see-all w-full shrink-0" onClick={() => setAllPeople((v) => !v)}>
                {allPeople ? 'Show less' : `See all ${crew.length}`}
              </button>
            )}
          </Panel>
        </div>
      </div>

      <QuickAddPanel />

      <Modal open={!!removing} onClose={() => setRemoving(null)} title={removing?.type === 'person' ? 'Remove person' : 'Remove category'}>
        {removing && (
          <div className="space-y-4">
            <p className="text-[14px] leading-relaxed">
              Remove <strong>{removing.name}</strong>?
            </p>
            <p className="muted text-[12.5px] leading-relaxed">
              {removing.type === 'person'
                ? 'If they appear on past entries they are hidden, not erased, so your totals stay the same. If they have nothing attached they are deleted. Anyone with an open balance has to be settled first.'
                : 'If any expense uses it, it is disabled rather than deleted, so past totals stay correct. A category nothing uses is deleted.'}
            </p>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setRemoving(null)} disabled={removing.busy}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                style={{ background: 'var(--rule-red)', borderColor: 'var(--rule-red)' }}
                onClick={confirmRemove}
                disabled={removing.busy}
              >
                {removing.busy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <IncomeSourceModal
        open={creating === 'income'}
        onClose={() => setCreating(null)}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setCreating(null);
        }}
      />

      <GoalModal
        open={creating === 'goal'}
        onClose={() => setCreating(null)}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setCreating(null);
        }}
      />

      <CategoryModal
        open={(!!creating && creating !== 'income' && creating !== 'goal') || !!editing}
        category={editing}
        defaultKind={creating === 'investment' ? 'investment' : 'expense'}
        onClose={() => {
          setCreating(null);
          setEditing(null);
        }}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setCreating(null);
          setEditing(null);
        }}
      />

      <PersonModal
        open={addingPerson || !!editingPerson}
        person={editingPerson}
        onClose={() => {
          setAddingPerson(false);
          setEditingPerson(null);
        }}
        onDone={async (msg) => {
          await refresh();
          toast(msg);
          setAddingPerson(false);
          setEditingPerson(null);
        }}
      />
    </div>
  );

}

/*
 * "System" is gone. Obsidian is the app's look, not one of two equal options,
 * and a device setting deciding which identity you get is how a product ends
 * up with none. Paper stays for anyone who prefers light.
 */
const THEMES: { value: ThemeChoice; label: string; hint: string }[] = [
  { value: 'light', label: 'Paper', hint: 'Cream and forest' },
  { value: 'dark', label: 'Obsidian', hint: 'Charcoal and electric lime' },
];

/** A rounded section, titled like the ledger's Transactions panel. */
/** The personal token behind the iPhone Shortcut. Shown once; making a new one kills the old. */
function QuickAddPanel() {
  const { data, mutate } = useSWR<{ active: boolean }>('/api/quick/token');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function make() {
    setBusy(true);
    try {
      const r = await api.post<{ token: string }>('/api/quick/token');
      setToken(r.token);
      await mutate({ active: true }, { revalidate: false });
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    setBusy(true);
    try {
      await api.del('/api/quick/token');
      setToken(null);
      await mutate({ active: false }, { revalidate: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Quick add from iPhone" index={4} compact>
      <div className="px-5 pb-5 space-y-3">
        <p className="muted text-[13px] leading-relaxed">
          A personal key for an iOS Shortcut: type an amount, pick a category, and it lands here. It can only add expenses and read the names of your categories and people.
        </p>
        {token && (
          <div className="rounded-xl p-3" style={{ background: 'var(--surface-2)' }}>
            <p className="micro mb-1.5">Your key — copy it now, it is not shown again</p>
            <p className="num text-[12.5px] break-all select-all">{token}</p>
            <button
              type="button"
              className="btn mt-2.5"
              onClick={() => {
                void navigator.clipboard?.writeText(token);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy key'}
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={make} disabled={busy}>
            {data?.active ? 'Make a new key' : 'Make my key'}
          </button>
          {data?.active && (
            <button type="button" className="btn" onClick={revoke} disabled={busy}>
              Turn off
            </button>
          )}
        </div>
        {data?.active && !token && <p className="muted text-[12px]">A key is active. Making a new one stops the old one working.</p>}
      </div>
    </Panel>
  );
}

function Panel({
  title,
  count,
  action,
  index,
  compact,
  bare,
  className = '',
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  index: number;
  /** Tighter header, for the left column that has to fit one screen. */
  compact?: boolean;
  /** No card: just the heading and its content on the page. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`${bare ? '' : 'ledger-panel'} row-in ${className}`} style={{ ['--i' as string]: index * 3 }}>
      <div className={`flex items-center justify-between gap-3 ${bare ? 'px-1 pb-2' : 'px-5'} ${bare ? '' : compact ? 'pt-3.5 pb-1.5' : 'pt-5 pb-3'}`}>
        <h2 className={`${compact ? 'text-[15px]' : 'text-[17px]'} font-semibold flex items-baseline gap-2`}>
          {title}
          {count !== undefined && <span className="micro">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const MARK = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** A row that does something: icon disc, a title and hint, a chevron. */
function ActionRow({
  label,
  hint,
  icon,
  href,
  onClick,
  tone,
  compact,
}: {
  label: string;
  hint: string;
  icon: string;
  href?: string;
  onClick?: () => void;
  tone?: string;
  compact?: boolean;
}) {
  const inner = (
    <>
      <span className={compact ? 'lrow-disc lrow-disc-sm' : 'lrow-disc'} style={tone ? { background: 'color-mix(in oklab, ' + tone + ' 14%, transparent)', color: tone } : undefined}>
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
          <path d={icon} {...MARK} />
        </svg>
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-[14.5px] font-semibold" style={tone ? { color: tone } : undefined}>
          {label}
        </span>
        <span className="block text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          {hint}
        </span>
      </span>
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden style={{ color: 'var(--text-ghost)' }}>
        <path d="M9 6l6 6-6 6" {...MARK} />
      </svg>
    </>
  );
  return href ? (
    <Link href={href} className={compact ? 'lrow-hit lrow-compact' : 'lrow-hit'}>
      {inner}
    </Link>
  ) : (
    <button type="button" className={`lrow-hit w-full ${compact ? 'lrow-compact' : ''}`} onClick={onClick}>
      {inner}
    </button>
  );
}

/** A category or person: tap to open, a round × to remove. */
function ManageRow({
  lead,
  title,
  sub,
  onOpen,
  onRemove,
  removeLabel,
  compact,
}: {
  compact?: boolean;
  lead: ReactNode;
  title: string;
  sub: string;
  onOpen: () => void;
  onRemove?: () => void;
  removeLabel: string;
}) {
  return (
    <li className="manage-row flex items-center group">
      <button type="button" className={`lrow-hit flex-1 min-w-0 ${compact ? 'lrow-compact' : ''}`} onClick={onOpen}>
        <span className={compact ? 'lrow-disc lrow-disc-sm' : 'lrow-disc'}>{lead}</span>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-[14.5px] font-semibold truncate">{title}</span>
          <span className="block text-[12.5px] truncate" style={{ color: 'var(--text-muted)' }}>
            {sub}
          </span>
        </span>
      </button>
      {onRemove && (
        <button type="button" className="lrow-icon mr-4 shrink-0" style={{ color: 'var(--rule-red)' }} onClick={onRemove} aria-label={removeLabel} title="Remove">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
            <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" {...MARK} />
          </svg>
        </button>
      )}
    </li>
  );
}

function PersonModal({
  open,
  person,
  onClose,
  onDone,
}: {
  open: boolean;
  /** Set to edit that person; null adds a new one. */
  person: PersonRow | null;
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [name, setName] = useState('');
  const [relationshipType, setRelationshipType] = useState<string>('friend');
  const [color, setColor] = useState(PALETTE[0]);
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  const identity = person?.id ?? 'new';
  if (key !== identity && open) {
    setKey(identity);
    setName(person?.name ?? '');
    setRelationshipType(person?.relationshipType && person.relationshipType !== 'self' ? person.relationshipType : 'friend');
    setColor(person?.color ?? PALETTE[0]);
    setImage(person?.image ?? null);
    setError(null);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (person) {
        const changed = image !== (person.image ?? null);
        await api.patch(`/api/people/${person.id}`, {
          name,
          color,
          ...(person.isSelf ? {} : { relationshipType }),
          ...(changed ? { image } : {}),
        });
        onDone('Person updated');
      } else {
        await api.post('/api/people', { name, relationshipType, color, ...(image ? { image } : {}) });
        setKey('');
        onDone('Person added');
      }
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={person ? `Edit ${person.name}` : 'Add person'}>
      <div className="space-y-4">
        <ImagePicker
          value={image}
          onChange={setImage}
          fallback={<PersonMark name={name || '?'} color={color} size={72} />}
        />
        <div>
          <label className="label" htmlFor="pname">
            Name
          </label>
          <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!person} />
        </div>
        {!person?.isSelf && (
          <div>
            <span className="label">Relationship</span>
            <div className="flex flex-wrap gap-2">
              {RELATIONSHIPS.map((r) => (
                <button key={r} className="chip capitalize" data-selected={relationshipType === r} onClick={() => setRelationshipType(r)}>
                  {r}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <span className="label">Colour</span>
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
        {error && (
          <p className="text-sm" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <button className="btn btn-primary" onClick={save} disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : person ? 'Save' : 'Add person'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CategoryModal({
  open,
  category,
  defaultKind = 'expense',
  onClose,
  onDone,
}: {
  open: boolean;
  category: CategoryRow | null;
  /** What a NEW category starts as — an income source opens ready to be one. */
  defaultKind?: 'expense' | 'income' | 'investment';
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('cash');
  const [color, setColor] = useState(PALETTE[0]);
  const [image, setImage] = useState<string | null>(null);
  const [kind, setKind] = useState('expense');
  const [budget, setBudget] = useState('');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  const identity = category?.id ?? `new-${defaultKind}`;
  if (key !== identity && open) {
    setKey(identity);
    setName(category?.name ?? '');
    setIcon(resolveIcon(category?.icon));
    setColor(category?.color ?? PALETTE[0]);
    setImage(category?.image ?? null);
    setKind(category?.kind ?? defaultKind);
    setBudget(category?.monthlyBudgetMinor ? String(category.monthlyBudgetMinor / 100) : '');
    setTarget(category?.targetMinor ? String(category.targetMinor / 100) : '');
    setTargetDate(category?.targetDate ?? '');
    setError(null);
  }

  async function save() {
    setBusy(true);
    setError(null);
    const payload = {
      name,
      icon,
      color,
      /* Only sent when it changed, so saving a rename does not re-upload the picture. */
      ...(image !== (category?.image ?? null) ? { image } : {}),
      kind,
      monthlyBudget: budget.trim() === '' ? null : Math.round(Number(budget) * 100) / 100,
      // A target only means anything on money being set aside.
      target: kind === 'investment' && target.trim() !== '' ? Math.round(Number(target) * 100) / 100 : null,
      targetDate: kind === 'investment' && targetDate ? targetDate : null,
    };
    try {
      if (category) {
        await api.patch(`/api/categories/${category.id}`, payload);
        onDone('Category updated');
      } else {
        await api.post('/api/categories', payload);
        onDone('Category added');
      }
    } catch (err) {
      setError(err instanceof RequestError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? `Edit ${category.name}` : defaultKind === 'income' ? 'New income source' : 'New category'}
    >
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="cname">
            Name
          </label>
          <input id="cname" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>

        <div>
          <span className="label">Type</span>
          <div className="flex flex-wrap gap-2">
            <button className="chip" data-selected={kind === 'expense'} onClick={() => setKind('expense')}>
              Spending
            </button>
            <button className="chip" data-selected={kind === 'investment'} onClick={() => setKind('investment')}>
              Investment
            </button>
            <button className="chip" data-selected={kind === 'income'} onClick={() => setKind('income')}>
              Income
            </button>
          </div>
          <p className="muted text-[12px] mt-2 leading-relaxed">
            {kind === 'income'
              ? 'Money arriving. Kept out of every spending figure, and what makes safe-to-spend and your savings rate possible.'
              : kind === 'investment'
                ? 'Money set aside rather than gone. Kept out of spending, and shown on the Investments screen.'
                : 'Ordinary spending. Counts towards the month.'}
          </p>
        </div>

        {/*
          A target is what turns an investment category into a fund. It lives
          here rather than on a screen of its own because a fund IS a category
          — giving one a number is the whole act of creating a goal.
        */}
        {kind === 'investment' && (
          <div className="well px-3.5 py-3.5">
            <p className="label mb-1">Make it a goal</p>
            <p className="muted text-[12px] mb-3 leading-relaxed">
              Give it a target and everything logged here becomes progress towards it — on the dashboard, with the
              monthly pace worked out for you.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="ctarget">
                  Target
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 muted">₹</span>
                  <input
                    id="ctarget"
                    className="input num"
                    inputMode="decimal"
                    value={target}
                    onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ''))}
                    placeholder="80,000"
                    style={{ paddingLeft: '1.9rem' }}
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="ctargetdate">
                  By when
                </label>
                <input
                  id="ctargetdate"
                  type="date"
                  className="input"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  disabled={!target.trim()}
                />
              </div>
            </div>
            {/* A target with no date is a wish. The date is what turns it into
                "₹10,286 a month", which is the only part you can act on. */}
            <p className="muted text-[11px] mt-2.5 leading-relaxed">
              {!target.trim()
                ? 'A target turns this category into a goal.'
                : targetDate
                  ? 'Pace and progress will show on your dashboard.'
                  : 'Add a date and the app works out what it needs each month. Without one you get progress, but no pace.'}
            </p>
          </div>
        )}

        {/* A budget caps spending. On money arriving, or money being set
            aside, there is nothing to cap — asking was just noise. */}
        {kind === 'expense' && (
          <div>
            <label className="label" htmlFor="cbudget">
              Monthly budget <span className="normal-case font-normal">— optional</span>
            </label>
            <input
              id="cbudget"
              className="input num"
              inputMode="decimal"
              value={budget}
              onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ''))}
              placeholder="No limit"
            />
            <p className="muted text-xs mt-1.5">
              Draws a pacing bar against this category so you can see it filling up.
            </p>
          </div>
        )}

        <ImagePicker
          label="Picture"
          rounded="lg"
          value={image}
          onChange={setImage}
          fallback={<CategoryIcon icon={icon} color={color} size={72} />}
        />

        <div>
          <label className="label">{image ? 'Icon (used where a picture does not fit)' : 'Icon'}</label>
          <div className="flex flex-wrap gap-2">
            {ICON_KEYS.map((k) => (
              <button
                key={k}
                className="chip px-2.5"
                data-selected={icon === k}
                onClick={() => setIcon(k)}
                aria-label={k}
                style={icon === k ? undefined : { color }}
              >
                <Icon name={k} size={18} />
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label">Colour</label>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
                className="w-8 h-8 rounded-full border-2"
                style={{ background: c, borderColor: color === c ? 'var(--text)' : 'transparent' }}
              />
            ))}
          </div>
        </div>

        {error && (
          <p className="text-sm" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2 justify-end pt-1">
          {category && (
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await api.patch(`/api/categories/${category.id}`, { isActive: !category.isActive });
                onDone(category.isActive ? 'Category disabled' : 'Category enabled');
                setBusy(false);
              }}
            >
              {category.isActive ? 'Disable' : 'Enable'}
            </button>
          )}
          <button className="btn btn-primary" onClick={save} disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
