'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { currentMonth, dayLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { InvestmentSummary } from '@/lib/investments';
import { useTilt } from '@/lib/use-tilt';
import { useReducedMotion } from './motion';

/*
 * THE TREE
 * --------
 * Everything put into investments, drawn as one tree that grows with it.
 *
 *   – The trunk's height and girth follow the lifetime total, on a curve, so
 *     ₹4,000 and ₹4,00,000 both read on the same page. The branching grows
 *     with it, evenly on both sides: a bigger total means more generations of
 *     branches, not a longer limb in one direction.
 *   – Every deposit is a leaf. The canopy fills from its middle outwards, so a
 *     monthly SIP adds one leaf a month all around the crown, oldest in the
 *     centre and newest at the edge.
 *   – A category is a colour, not a branch: its leaves are drawn in it, and
 *     choosing it from the labels lights those leaves and dims the rest.
 *   – Only the 50 latest deposits are known one by one, so older ones appear
 *     as unlabelled leaves. They are counted, just not individually tappable.
 *
 * It is drawn from contributions and nothing else. The app has no prices, so
 * a taller tree means more went in, not that it earned — and it never wilts.
 *
 * The shape is deterministic: the same data always draws the same tree, which
 * only ever grows.
 */

type Pt = { x: number; y: number };
type Cat = InvestmentSummary['byCategory'][number];
type Entry = InvestmentSummary['recent'][number];

const W = 640;
const H = 560;
const GROUND = 520;
const CX = 320;

/* ---------- small deterministic helpers ---------- */

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const quad = (p0: Pt, c: Pt, p1: Pt, t: number): Pt => ({
  x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * c.x + t * t * p1.x,
  y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * c.y + t * t * p1.y,
});
const quadTan = (p0: Pt, c: Pt, p1: Pt, t: number): Pt => ({
  x: 2 * (1 - t) * (c.x - p0.x) + 2 * t * (p1.x - c.x),
  y: 2 * (1 - t) * (c.y - p0.y) + 2 * t * (p1.y - c.y),
});

/** 0–1: how grown the tree is. A curve, not a line — see the note above. */
function growth(totalMinor: number): number {
  const rupees = totalMinor / 100;
  return Math.min(1, Math.log(1 + rupees / 20000) / Math.log(101));
}
function stageName(g: number, empty: boolean): string {
  if (empty) return 'Not planted yet';
  if (g < 0.12) return 'Seedling';
  if (g < 0.3) return 'Sapling';
  if (g < 0.55) return 'Young tree';
  if (g < 0.8) return 'Growing tree';
  return 'Mature tree';
}

/* ---------- the layout ---------- */

type Leaf = {
  key: string;
  id: string | null; // null for the older, unlabelled ones
  catId: string;
  color: string;
  x: number;
  y: number;
  rot: number;
  s: number;
  tone: number;
  entry?: Entry;
};
type Seg = { p0: Pt; c: Pt; p1: Pt; gen: number; w: number; ang: number };

const MAX_LEAVES = 220;
/** Leaves are green; each category gets its own shade so they can still be told apart. */
const GREENS = ['#4caf63', '#2f9150', '#7bc96f', '#a3d977', '#3e9d7a', '#68b88a', '#8fcf6a', '#2b7a45'];
const toRad = (d: number) => (d * Math.PI) / 180;

function build(data: InvestmentSummary) {
  const g = growth(data.lifetimeMinor);
  const empty = data.lifetimeMinor <= 0;
  const r = rng(hash('money-flow-tree'));

  /* ----- trunk: straight, tapering, a hair of bend ----- */
  const trunkH = empty ? 46 : 88 + 112 * g;
  const p0: Pt = { x: CX, y: GROUND };
  const pc: Pt = { x: CX + 5, y: GROUND - trunkH * 0.5 };
  const p1: Pt = { x: CX, y: GROUND - trunkH };
  const bw = empty ? 4 : 8 + 12 * g;
  const tw = empty ? 1.4 : 2.6 + 3 * g;
  const left: string[] = [];
  const right: string[] = [];
  const N = 20;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const p = quad(p0, pc, p1, t);
    const tg = quadTan(p0, pc, p1, t);
    const len = Math.hypot(tg.x, tg.y) || 1;
    const nx = -tg.y / len;
    const ny = tg.x / len;
    let w = lerp(bw, tw, Math.pow(t, 0.85));
    if (t < 0.08) w += 8 * (1 - t / 0.08) * (empty ? 0.4 : 1); // the flare at the roots
    left.push(`${(p.x + nx * w).toFixed(1)} ${(p.y + ny * w).toFixed(1)}`);
    right.push(`${(p.x - nx * w).toFixed(1)} ${(p.y - ny * w).toFixed(1)}`);
  }
  const trunk = `M${left.join(' L')} L${right.reverse().join(' L')} Z`;

  /* ----- branches: a symmetric fork, more generations as it grows ----- */
  const gens = empty ? 0 : Math.max(1, Math.min(4, 1 + Math.round(3.4 * Math.pow(g, 0.7))));
  const segs: Seg[] = [];
  const addSeg = (from: Pt, angDeg: number, len: number, gen: number, w: number) => {
    const a = toRad(angDeg);
    const to: Pt = { x: from.x + Math.sin(a) * len, y: from.y - Math.cos(a) * len };
    const bendDir = angDeg < 0 ? -1 : 1;
    const c: Pt = {
      x: (from.x + to.x) / 2 + bendDir * len * 0.06 * Math.cos(a),
      y: (from.y + to.y) / 2 - len * 0.06 * Math.abs(Math.sin(a)),
    };
    segs.push({ p0: from, c, p1: to, gen, w, ang: angDeg });
    return to;
  };
  const split = (from: Pt, ang: number, len: number, gen: number, w: number) => {
    if (gen > gens) return;
    const end = addSeg(from, ang, len, gen, w);
    if (gen === gens) return;
    const spread = 22 + r() * 8;
    split(end, ang - spread, len * 0.72, gen + 1, Math.max(1.5, w * 0.62));
    split(end, ang + spread, len * 0.72, gen + 1, Math.max(1.5, w * 0.62));
  };
  if (!empty) {
    const top = p1;
    const w1 = Math.max(2.4, tw * 0.9);
    const l1 = trunkH * 0.58;
    split(top, -32 + (r() - 0.5) * 6, l1, 1, w1);
    split(top, (r() - 0.5) * 6, l1 * 1.05, 1, w1);
    split(top, 32 + (r() - 0.5) * 6, l1, 1, w1);
    if (gens >= 2) {
      /* two lower limbs a side, so the crown is wide as well as tall */
      for (const [t, a, k] of [[0.52, 58, 0.5], [0.74, 46, 0.42]] as const) {
        const at = quad(p0, pc, p1, t);
        for (const side of [-1, 1]) split(at, side * (a + (r() - 0.5) * 8), trunkH * k, 1, Math.max(2, tw * 0.85));
      }
    }
  }

  /* ----- the deposits, oldest first ----- */
  const cats = [...data.byCategory].sort((a, b) => b.totalMinor - a.totalMinor);
  const colorOf = new Map(cats.map((c, i) => [c.categoryId, GREENS[i % GREENS.length]]));
  const maxDeposit = Math.max(1, ...data.recent.map((e) => e.amountMinor));
  const known = [...data.recent].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const knownBy = new Map<string, number>();
  for (const e of known) knownBy.set(e.category.id, (knownBy.get(e.category.id) ?? 0) + 1);
  const anonSeq: { catId: string }[] = [];
  for (const c of cats) {
    const n = Math.max(0, c.count - (knownBy.get(c.categoryId) ?? 0));
    for (let k = 0; k < n; k++) anonSeq.push({ catId: c.categoryId });
  }
  const room = Math.max(0, MAX_LEAVES - known.length);
  const anon = anonSeq.slice(Math.max(0, anonSeq.length - room));
  const total = anon.length + known.length;

  /* ----- leaf sites on the last two generations, filled centre-outwards ----- */
  const outer = segs.filter((sg) => sg.gen >= Math.max(1, gens - 1));
  const need = total + 8;
  const per = outer.length ? Math.ceil(need / outer.length) : 0;
  const centre: Pt = { x: CX, y: GROUND - trunkH * 1.05 - 40 };
  type Site = { x: number; y: number; rot: number; d: number };
  const sites: Site[] = [];
  outer.forEach((sg, si) => {
    for (let k = 0; k < per; k++) {
      const t = Math.min(1, 0.4 + 0.6 * ((k + 0.5) / per) + (r() - 0.5) * 0.06);
      const p = quad(sg.p0, sg.c, sg.p1, t);
      const tg = quadTan(sg.p0, sg.c, sg.p1, t);
      const ang = (Math.atan2(tg.y, tg.x) * 180) / Math.PI;
      const sign = (k + si) % 2 === 0 ? 1 : -1;
      const len = Math.hypot(tg.x, tg.y) || 1;
      const off = sign * (3 + r() * 9);
      const x = p.x + (-tg.y / len) * off;
      const y = p.y + (tg.x / len) * off;
      sites.push({ x, y, rot: ang + sign * (38 + r() * 32), d: Math.hypot(x - centre.x, (y - centre.y) * 1.25) + r() * 14 });
    }
  });
  sites.sort((a, b) => a.d - b.d);
  /* Keep leaves apart: take sites in order, skipping any too close to one already
     taken, and only fall back to the skipped ones if the tree runs out of room.
     Leaves piled on one another cannot be told apart, let alone tapped. */
  const MIN_GAP = 26;
  const spread: Site[] = [];
  const skipped: Site[] = [];
  for (const st of sites) {
    if (spread.every((o) => Math.hypot(o.x - st.x, o.y - st.y) >= MIN_GAP)) spread.push(st);
    else skipped.push(st);
  }
  sites.length = 0;
  sites.push(...spread, ...skipped);

  const shrink = total > 120 ? 0.82 : 1;
  const leaves: Leaf[] = [];
  const seq: { catId: string; entry?: Entry }[] = [...anon, ...known.map((e) => ({ catId: e.category.id, entry: e }))];
  seq.forEach((it, j) => {
    const site = sites[j];
    if (!site) return;
    const color = colorOf.get(it.catId) ?? GREENS[0];
    leaves.push({
      key: `${it.catId}-${j}`,
      id: it.entry?.id ?? null,
      catId: it.catId,
      color,
      x: site.x,
      y: site.y,
      rot: site.rot,
      s: (it.entry ? 0.85 + 0.7 * Math.min(1, it.entry.amountMinor / maxDeposit) : 0.88 + r() * 0.14) * shrink * 1.22,
      tone: r(),
      entry: it.entry,
    });
  });

  /* ----- the frame: only as big as the tree, so a young one is not lost in sky ----- */
  let minX = CX - 40;
  let maxX = CX + 40;
  let minY = GROUND - trunkH;
  for (const sg of segs) {
    for (const pt of [sg.p0, sg.c, sg.p1]) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
    }
  }
  for (const l of leaves) {
    minX = Math.min(minX, l.x - 14);
    maxX = Math.max(maxX, l.x + 14);
    minY = Math.min(minY, l.y - 14);
  }
  const half = Math.min(W / 2, Math.max(130, Math.max(CX - minX, maxX - CX) + 26));
  const vw = half * 2;
  const top = Math.max(0, minY - 26);
  const vh = Math.min(H, GROUND + 34 - top);
  const view = { x: CX - half, y: GROUND + 34 - vh, w: vw, h: vh };

  return { g, empty, trunk, segs, leaves, cats, colorOf, view };
}

/* ---------- the component ---------- */

type Sel = { kind: 'cat'; id: string } | { kind: 'leaf'; id: string; catId: string } | null;

const LEAF = 'M0 0C5 -5 12 -4.5 16 0C12 4.5 5 5 0 0Z';

export function InvestmentTree({
  data,
  onEdit,
  open,
  onOpenChange,
}: {
  data: InvestmentSummary;
  onEdit: (entryId: string) => void;
  /** Whether its details are showing. Held by the page, which gives the tree the
   *  room and puts the wallet away while it is. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const tilt = useTilt(reduced);
  const tree = useMemo(() => build(data), [data]);
  const [sel, setSel] = useState<Sel>(null);
  /* Tapping the tree opens its details; tapping anywhere else puts it away. */
  const setOpen = onOpenChange;
  const root = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  /* The tree itself, its labels and its figures count as the tree. Empty space
     around them — inside this box or not — does not, so tapping it puts the tree
     away the way it does the wallet. */
  const onTree = (t: EventTarget | null) => {
    const el = t as Element | null;
    if (!el) return false;
    if (el.closest('[data-tr-keep]')) return true;
    return !!svgRef.current && svgRef.current.contains(el) && el !== svgRef.current;
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (onTree(t) || t?.closest('[role="dialog"], [data-toast]')) return;
      setOpen(false);
      setSel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSel(null);
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  /* what the recent deposits say — the 50 latest, which is all that is known one by one */
  const month = currentMonth();
  const monthMinor = data.recent.filter((e) => e.date.startsWith(month)).reduce((t, e) => t + e.amountMinor, 0);
  const last = data.recent.reduce<Entry | null>((m, e) => (!m || e.date > m.date ? e : m), null);

  const focusCat = sel ? (sel.kind === 'cat' ? sel.id : sel.catId) : null;
  const leafEntry = sel?.kind === 'leaf' ? tree.leaves.find((l) => l.id === sel.id)?.entry ?? null : null;
  const focusCatRow = tree.cats.find((c) => c.categoryId === focusCat) ?? null;
  const stage = stageName(tree.g, tree.empty);

  return (
    <div
      className="tr"
      data-open={open || undefined}
      ref={(el) => {
        root.current = el;
        (tilt as { current: HTMLDivElement | null }).current = el;
      }}
      onClick={(e) => {
        if (!open || onTree(e.target)) setOpen(true);
      }}
    >
      <div className="tr-main">
      <svg
        ref={svgRef}
        viewBox={`${tree.view.x.toFixed(0)} ${tree.view.y.toFixed(0)} ${tree.view.w.toFixed(0)} ${tree.view.h.toFixed(0)}`}
        className="tr-svg"
        role="img"
        aria-label={`Your investments as a tree: ${stage}, ${formatINR(data.lifetimeMinor)} put in over ${data.contributionCount} ${data.contributionCount === 1 ? 'deposit' : 'deposits'}.`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSel(null);
        }}
        data-focus={focusCat ? '' : undefined}
      >
        <defs>
          <linearGradient id="tr-wood" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#3b3129" />
            <stop offset=".5" stopColor="#6b5a4c" />
            <stop offset="1" stopColor="#3b3129" />
          </linearGradient>
          <radialGradient id="tr-ground" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="currentColor" stopOpacity=".16" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse cx={CX} cy={GROUND + 6} rx={Math.min(270, tree.view.w / 2 - 8)} ry="26" fill="url(#tr-ground)" className="tr-ground" />
        <path
          d={`M${CX - 150} ${GROUND + 4} q60 -7 150 -1 t150 1`}
          fill="none"
          stroke="currentColor"
          strokeOpacity=".22"
          strokeWidth="2"
          strokeLinecap="round"
        />

        <g className="tr-lean">
          <g className="tr-sway">
            <path d={tree.trunk} fill="url(#tr-wood)" className="tr-trunk" />

            {tree.segs.map((sg, i) => (
              <path
                key={i}
                d={`M${sg.p0.x.toFixed(1)} ${sg.p0.y.toFixed(1)} Q${sg.c.x.toFixed(1)} ${sg.c.y.toFixed(1)} ${sg.p1.x.toFixed(1)} ${sg.p1.y.toFixed(1)}`}
                fill="none"
                stroke="url(#tr-wood)"
                strokeWidth={sg.w}
                strokeLinecap="round"
                pathLength={1}
                className="tr-limb"
                style={{ ['--bi' as string]: sg.gen }}
              />
            ))}

            {tree.leaves.map((l, idx) => {
              const on = focusCat === l.catId;
              const isSel = sel?.kind === 'leaf' && sel.id === l.id;
              const fill = `color-mix(in srgb, ${l.color} ${Math.round(80 + l.tone * 20)}%, ${l.tone > 0.5 ? '#ffffff' : '#0c1a12'})`;
              return (
                <g key={l.key} transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.rot.toFixed(0)}) scale(${l.s.toFixed(2)})`}>
                  <path
                    d={LEAF}
                    fill={fill}
                    className="tr-leaf"
                    data-known={l.id ? '' : undefined}
                    data-on={on || undefined}
                    data-sel={isSel || undefined}
                    style={{ ['--li' as string]: Math.min(idx, 90) }}
                    {...(l.id
                      ? {
                          /* A little invisible rim makes a small leaf easier to hit, without
                             a box that would cover the leaf behind it. */
                          stroke: isSel ? undefined : 'transparent',
                          strokeWidth: isSel ? undefined : 5,
                          onClick: () => {
                            /* Bubbles on to the tree, which opens its details. */
                            setSel(isSel ? null : { kind: 'leaf', id: l.id!, catId: l.catId });
                            setOpen(true);
                          },
                        }
                      : { pointerEvents: 'none' as const })}
                  >
                    {l.entry && (
                      <title>{`${l.entry.note || l.entry.category.name} · ${dayLabel(l.entry.date)} · ${formatINR(l.entry.amountMinor)}`}</title>
                    )}
                  </path>
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      <div className="tr-info" data-tr-keep aria-live="polite" hidden={!leafEntry && !focusCatRow}>
        {leafEntry ? (
          <>
            <span className="tr-dot" style={{ background: tree.colorOf.get(leafEntry.category.id) ?? GREENS[0] }} />
            <span className="font-semibold truncate">{leafEntry.note || leafEntry.category.name}</span>
            <span className="muted num">
              {dayLabel(leafEntry.date)} · {formatINR(leafEntry.amountMinor)}
            </span>
            <button type="button" className="tr-link" onClick={() => onEdit(leafEntry.id)}>
              Edit
            </button>
          </>
        ) : focusCatRow ? (
          <>
            <span className="tr-dot" style={{ background: tree.colorOf.get(focusCatRow.categoryId) ?? GREENS[0] }} />
            <span className="font-semibold">{focusCatRow.name}</span>
            <span className="muted num">
              {formatINR(focusCatRow.totalMinor)} · {focusCatRow.count} {focusCatRow.count === 1 ? 'deposit' : 'deposits'}
            </span>
          </>
        ) : null}
      </div>


      </div>

      {/* the details, once you have touched the tree: its figures on one side,
          what it is made of on the other */}
      <aside className="tr-side tr-side-l" inert={!open}>
        <div className="tr-side-in">
          <div className="tr-panel" data-tr-keep>
            <div className="gw-tile">
              <p className="micro">Put in</p>
              <p className="num gw-tile-v">{formatINR(data.lifetimeMinor)}</p>
            </div>
            <div className="gw-tile">
              <p className="micro">Deposits</p>
              <p className="num gw-tile-v">{data.contributionCount}</p>
            </div>
            <div className="gw-tile">
              <p className="micro">This month</p>
              <p className="num gw-tile-v">{formatINR(monthMinor)}</p>
            </div>
            <div className="gw-tile">
              <p className="micro">Last deposit</p>
              <p className="num gw-tile-v">{last ? `${dayLabel(last.date)} · ${formatINR(last.amountMinor, { compact: true })}` : '—'}</p>
            </div>
          </div>
        </div>
      </aside>
      <aside className="tr-side tr-side-r" inert={!open}>
        <div className="tr-side-in">
          {leafEntry && (
            <div className="tr-sel" data-tr-keep>
              <span className="tr-dot" style={{ background: tree.colorOf.get(leafEntry.category.id) ?? GREENS[0] }} />
              <span className="font-semibold">{leafEntry.note || leafEntry.category.name}</span>
              <span className="muted num">
                {dayLabel(leafEntry.date)} · {formatINR(leafEntry.amountMinor)}
              </span>
              <button type="button" className="tr-link ml-auto" onClick={() => onEdit(leafEntry.id)}>
                Edit
              </button>
            </div>
          )}
          <h3 className="gw-gh mt-3">What it is made of</h3>
          <ul className="tr-cats" data-tr-keep>
            {tree.cats.map((c) => {
              const share = data.lifetimeMinor > 0 ? c.totalMinor / data.lifetimeMinor : 0;
              const on = focusCat === c.categoryId;
              return (
                <li key={c.categoryId}>
                  <button
                    type="button"
                    className="tr-cat"
                    data-on={on || undefined}
                    onClick={() => setSel(on && sel?.kind === 'cat' ? null : { kind: 'cat', id: c.categoryId })}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="tr-dot" style={{ background: tree.colorOf.get(c.categoryId) ?? GREENS[0] }} />
                      <span className="font-medium truncate">{c.name}</span>
                      <span className="micro num shrink-0">
                        {c.count} {c.count === 1 ? 'deposit' : 'deposits'}
                      </span>
                    </span>
                    <span className="num font-semibold shrink-0">{formatINR(c.totalMinor)}</span>
                    <span className="tr-cat-bar">
                      <span style={{ width: `${Math.round(share * 100)}%`, background: tree.colorOf.get(c.categoryId) ?? GREENS[0] }} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>
    </div>
  );
}
