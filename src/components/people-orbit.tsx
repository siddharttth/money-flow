'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { dayLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { ageLabel, daysSince, heatOf, stateOf, type PeopleRow } from '@/lib/people-view';
import { PersonMark } from './icons';
import { rectOf, type Origin } from './fly-avatar';
import { useReducedMotion } from './motion';

/*
 * THE SOLAR SYSTEM
 * ----------------
 * You are the sun. Everyone with something open between you and them is a
 * planet on an orbit of its own, tilted so the system reads as 3D — a planet
 * on the near side of its orbit passes in front of you, grows and brightens;
 * on the far side it passes behind, smaller and dimmer.
 *
 *   - Someone who owes YOU circles anticlockwise; someone YOU owe circles
 *     clockwise. The bigger the balance, the bigger the planet and the closer
 *     the orbit, and closer orbits are faster.
 *   - Settled people with a history are the asteroid belt, drifting out past the
 *     planets. People you have never dealt with are stars.
 *   - Everything can be played with. Drag one and throw it; it springs back to
 *     its orbit and carries on. Bodies knock into one another on the way.
 *   - Hover a body and it stops, so you can aim at it, and a card tells you who
 *     it is, what is open and how it got there. On a phone, tap.
 */

type Kind = 'planet' | 'asteroid' | 'star' | 'rock';
type Spec = {
  id: string;
  kind: Kind;
  r: number;
  /** Orbit radii (px) around the centre — ry is rx squashed by the tilt. */
  rx: number;
  ry: number;
  /** Radians per second, signed: positive is clockwise on screen. */
  omega: number;
  phase: number;
  /** Where a star sits (they do not orbit, they drift in place). */
  sx: number;
  sy: number;
  row?: PeopleRow;
};
type Sim = {
  theta: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  paused: boolean;
  held: boolean;
  tx: number;
  ty: number;
  /** Last frame's position, for hover cards and collisions. */
  x: number;
  y: number;
  /** Where the orbit itself put it, before any throw — what overlap is judged on. */
  bx: number;
  by: number;
  /** 0 on the far side of its orbit, 1 on the near side. */
  depth: number;
  /** A multiplier on its orbital speed: eased down to let another planet by. */
  speed: number;
};

const TAU = Math.PI * 2;
const K = 9; // spring pulling a thrown body back
const C = 3.4; // and its damping — a little under critical, so it overshoots once

/* A small seeded generator, so the sky is the same sky every time. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function PeopleOrbit({
  rows,
  me,
  net,
  onOpen,
  onAct,
}: {
  /** Everyone but you. */
  rows: PeopleRow[];
  me: PeopleRow | undefined;
  net: number;
  /** `origin` is the body's place on screen, so the panel can fly the face in from it. */
  onOpen: (id: string, origin?: Origin) => void;
  /** Remind what is owed to you; settle what you owe. */
  onAct: (row: PeopleRow) => void;
}) {
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const sims = useRef(new Map<string, Sim>());

  /* The card: who it is about, where to draw it, and whether a tap pinned it. */
  const [card, setCard] = useState<{ id: string; x: number; y: number; r: number; pinned: boolean } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => {
      const w = el.clientWidth;
      if (w > 0) setSize({ w, h: w < 560 ? 400 : Math.max(430, Math.min(600, Math.round(w * 0.36))) });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const w = size?.w ?? 0;
  const h = size?.h ?? 470;
  /* On a phone the system is wider than the screen: flat ellipses, the whole plane
     tipped up to the right, and the outer orbits running off both edges. A planet
     that goes out of frame simply comes back round. */
  const narrow = w > 0 && w < 560;
  const rot = narrow ? -0.19 : 0; // radians — about 11°, anticlockwise
  const scale = narrow ? 0.9 : Math.max(0.66, Math.min(1, w / 900));
  const centreR = (narrow ? 30 : 40) * scale;
  const cx = w / 2;
  const cy = h / 2;

  /* ---- who is what ---- */
  const specs = useMemo<Spec[]>(() => {
    if (!w) return [];
    const maxRx = narrow ? w * 0.86 : w / 2 - 34 * scale;
    const innerRx = centreR + (narrow ? 66 : 62) * scale;
    const planetOuter = Math.max(innerRx + 10, narrow ? w * 0.66 : maxRx * 0.76);
    const tilt = narrow ? 0.5 : Math.min(0.42, (h / 2 - 40 * scale) / maxRx);

    const open = rows.filter((r) => r.balanceMinor !== 0).sort((a, b) => Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor));
    const settled = rows.filter((r) => r.balanceMinor === 0);
    const belt = settled.filter((r) => r.lastEntryDate || r.count > 0 || r.spendMinor > 0);
    const stars = settled.filter((r) => !(r.lastEntryDate || r.count > 0 || r.spendMinor > 0));
    const maxBal = Math.max(1, ...open.map((r) => Math.abs(r.balanceMinor)));
    const out: Spec[] = [];

    open.forEach((row, i) => {
      const rx = open.length === 1 ? (innerRx + planetOuter) / 2 : innerRx + ((planetOuter - innerRx) * i) / (open.length - 1);
      /* Closer is faster (roughly Kepler); clockwise if you owe, anticlockwise if they owe you. */
      const speed = 0.34 * Math.pow(innerRx / rx, 1.45);
      out.push({
        id: row.person.id,
        kind: 'planet',
        r: narrow ? 14 + 12 * Math.sqrt(Math.abs(row.balanceMinor) / maxBal) : (21 + 22 * Math.sqrt(Math.abs(row.balanceMinor) / maxBal)) * scale,
        rx,
        ry: rx * tilt,
        omega: (row.balanceMinor < 0 ? 1 : -1) * speed,
        phase: (i * 2.399963 + 0.8) % TAU,
        sx: 0,
        sy: 0,
        row,
      });
    });

    belt.forEach((row, i) => {
      const g = rng(`belt:${row.person.id}`);
      const rx = maxRx * (narrow ? 0.88 + g() * 0.1 : 0.87 + g() * 0.1);
      out.push({
        id: row.person.id,
        kind: 'asteroid',
        r: (narrow ? 8 + g() * 3 : (9 + g() * 4) * scale),
        rx,
        ry: rx * tilt,
        omega: -(0.075 + g() * 0.05),
        phase: (i / Math.max(1, belt.length)) * TAU + g(),
        sx: 0,
        sy: 0,
        row,
      });
    });

    /* Loose rock between them, for the belt to look like a belt. */
    const g = rng('rocks');
    for (let i = 0; i < 26; i++) {
      const rx = maxRx * (0.85 + g() * 0.15);
      out.push({
        id: `rock-${i}`,
        kind: 'rock',
        r: (1.6 + g() * 2.2) * scale,
        rx,
        ry: rx * tilt,
        omega: -(0.07 + g() * 0.06),
        phase: g() * TAU,
        sx: 0,
        sy: 0,
      });
    }

    stars.forEach((row) => {
      const s = rng(`star:${row.person.id}`);
      /* Anywhere in the sky but the middle. */
      let x = 0;
      let y = 0;
      for (let k = 0; k < 12; k++) {
        x = 18 + s() * (w - 36);
        y = 18 + s() * (h - 36);
        if (Math.hypot((x - cx) / (w / 2), (y - cy) / (h / 2)) > 0.62) break;
      }
      out.push({ id: row.person.id, kind: 'star', r: (4.5 + s() * 3) * scale, rx: 6 + s() * 8, ry: 4 + s() * 6, omega: 0.12 + s() * 0.12, phase: s() * TAU, sx: x, sy: y, row });
    });

    return out;
  }, [rows, w, h, scale, centreR, cx, cy, narrow]);

  /* ---- the loop ---- */
  useEffect(() => {
    if (!w || !specs.length) return;
    const live = new Set(specs.map((s) => s.id));
    for (const id of [...sims.current.keys()]) if (!live.has(id)) sims.current.delete(id);
    for (const s of specs) {
      const prev = sims.current.get(s.id);
      if (!prev) {
        sims.current.set(s.id, { theta: s.phase, dx: 0, dy: 0, vx: 0, vy: 0, paused: false, held: false, tx: 0, ty: 0, x: cx, y: cy, bx: cx, by: cy, depth: 0.5, speed: 1 });
      }
    }

    let raf = 0;
    let last = performance.now();

    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const base = (s: Spec, sim: Sim): [number, number] => {
      if (s.kind === 'star') return [s.sx + s.rx * Math.cos(sim.theta * 0.7), s.sy + s.ry * Math.sin(sim.theta)];
      /* Round the ellipse, then tip the whole plane by `rot` about the sun. */
      const ex = s.rx * Math.cos(sim.theta);
      const ey = s.ry * Math.sin(sim.theta);
      return [cx + ex * cr - ey * sr, cy + ex * sr + ey * cr];
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      /* Planets give way. Where two orbits put planets on top of one another on
         screen, the one on the far side eases off and the near one presses on, until
         they have passed. Judged on where the orbits put them, not where a throw did. */
      const planets = specs.filter((s) => s.kind === 'planet');
      const want = new Map<string, number>(planets.map((s) => [s.id, 1]));
      for (let a = 0; a < planets.length; a++) {
        for (let b = a + 1; b < planets.length; b++) {
          const A = sims.current.get(planets[a].id)!;
          const B = sims.current.get(planets[b].id)!;
          const close = Math.hypot(A.bx - B.bx, A.by - B.by) < planets[a].r + planets[b].r + 8;
          if (!close) continue;
          const [back, front] = A.depth < B.depth || (A.depth === B.depth && planets[a].id < planets[b].id) ? [planets[a], planets[b]] : [planets[b], planets[a]];
          want.set(back.id, Math.min(want.get(back.id)!, 0.22));
          want.set(front.id, Math.max(want.get(front.id)!, 1.35));
        }
      }

      /* Out of frame is not worth waiting for: whatever has left the box hurries round
         and eases back to its own pace as it returns. */
      const away = (sim: Sim, r: number) => sim.bx < -r || sim.bx > w + r;
      for (const s of specs) {
        const sim = sims.current.get(s.id)!;
        const hurry = narrow && s.kind !== 'star' && away(sim, s.r) ? 3 : 1;
        if (s.kind === 'planet') {
          const target = hurry > 1 ? 3 : (want.get(s.id) ?? 1);
          sim.speed += (target - sim.speed) * Math.min(1, dt * (hurry > 1 ? 6 : 3.2));
        }
        if (!reduced && !sim.paused && !sim.held) sim.theta += s.omega * (s.kind === 'planet' ? sim.speed : hurry) * dt;
        const [bx, by] = base(s, sim);
        sim.bx = bx;
        sim.by = by;
        sim.depth = s.kind === 'star' ? 0.5 : (Math.sin(sim.theta) + 1) / 2;

        if (sim.held) {
          sim.dx = sim.tx - bx;
          sim.dy = sim.ty - by;
        } else {
          /* Pulled back toward the orbit: a spring with a little overshoot. */
          sim.vx += (-K * sim.dx - C * sim.vx) * dt;
          sim.vy += (-K * sim.dy - C * sim.vy) * dt;
          sim.dx += sim.vx * dt;
          sim.dy += sim.vy * dt;
          if (Math.abs(sim.dx) + Math.abs(sim.dy) + Math.abs(sim.vx) + Math.abs(sim.vy) < 0.05) {
            sim.dx = sim.dy = sim.vx = sim.vy = 0;
          }
        }
        sim.x = bx + sim.dx;
        sim.y = by + sim.dy;
      }

      /* Bodies knock into one another — but only when one has been moved, so the
         orbits themselves are never pushed about. */
      const play = specs.filter((s) => s.kind !== 'rock');
      for (let a = 0; a < play.length; a++) {
        for (let b = a + 1; b < play.length; b++) {
          const A = sims.current.get(play[a].id)!;
          const B = sims.current.get(play[b].id)!;
          const disturbed = A.held || B.held || Math.abs(A.dx) + Math.abs(A.dy) > 3 || Math.abs(B.dx) + Math.abs(B.dy) > 3;
          if (!disturbed) continue;
          const ddx = B.x - A.x;
          const ddy = B.y - A.y;
          const dist = Math.hypot(ddx, ddy) || 0.01;
          const gap = play[a].r + play[b].r - dist;
          if (gap <= 0) continue;
          const nx = ddx / dist;
          const ny = ddy / dist;
          const ma = play[a].r * play[a].r;
          const mb = play[b].r * play[b].r;
          const wa = A.held ? 0 : mb / (ma + mb);
          const wb = B.held ? 0 : ma / (ma + mb);
          if (!A.held) { A.dx -= nx * gap * wa; A.dy -= ny * gap * wa; A.vx -= nx * gap * 14 * wa; A.vy -= ny * gap * 14 * wa; }
          if (!B.held) { B.dx += nx * gap * wb; B.dy += ny * gap * wb; B.vx += nx * gap * 14 * wb; B.vy += ny * gap * 14 * wb; }
        }
      }

      /* Out to the screen, in one pass, with no re-render. */
      for (const s of specs) {
        const sim = sims.current.get(s.id)!;
        const el = nodes.current.get(s.id);
        if (!el) continue;
        const depth = sim.depth; // 0 far side … 1 near side
        const sc = s.kind === 'star' ? 1 : 0.68 + 0.52 * depth;
        el.style.transform = `translate(${(sim.x - s.r).toFixed(1)}px, ${(sim.y - s.r).toFixed(1)}px) scale(${sc.toFixed(3)})`;
        if (s.kind === 'star') {
          el.style.opacity = '';
          el.style.filter = '';
        } else {
          /* In the light on the near side, in the sun's shadow on the far: dim, dark and small. */
          const lit = Math.pow(depth, 1.25);
          el.style.opacity = String((0.24 + 0.76 * lit).toFixed(3));
          el.style.filter = `brightness(${(0.42 + 0.58 * lit).toFixed(3)}) saturate(${(0.6 + 0.4 * lit).toFixed(3)})`;
        }
        el.style.zIndex = s.kind === 'star' ? '1' : sim.held ? '40' : String(Math.round(6 + depth * 10 + (s.kind === 'planet' ? 1 : 0)));
      }

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [specs, w, h, cx, cy, reduced, rot, narrow]);

  /* ---- hover, drag, tap ---- */
  const cancelHide = () => clearTimeout(hideTimer.current);
  const hideSoon = () => {
    cancelHide();
    hideTimer.current = setTimeout(() => {
      setCard((c) => {
        if (c?.pinned) return c;
        if (c) {
          const sim = sims.current.get(c.id);
          if (sim) sim.paused = false;
        }
        return null;
      });
    }, 220);
  };
  const showCard = (s: Spec, pinned: boolean) => {
    cancelHide();
    const sim = sims.current.get(s.id);
    if (!sim) return;
    sim.paused = true;
    setCard((prev) => {
      if (prev && prev.id !== s.id) {
        const was = sims.current.get(prev.id);
        if (was) was.paused = false;
      }
      return { id: s.id, x: sim.x, y: sim.y, r: s.r, pinned };
    });
  };
  const closeCard = () => {
    cancelHide();
    setCard((c) => {
      if (c) {
        const sim = sims.current.get(c.id);
        if (sim) sim.paused = false;
      }
      return null;
    });
  };

  const drag = useRef<{ id: string; sx: number; sy: number; moved: boolean; lx: number; ly: number; lt: number; vx: number; vy: number } | null>(null);
  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const byId = new Map(rows.map((r) => [r.person.id, r]));
  const cardRow = card ? byId.get(card.id) : undefined;

  return (
    <div>
      <div
        ref={box}
        className="orb orb-space"
        style={{ height: h }}
        onClick={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.orb-rings, .orb-sky')) closeCard();
        }}
      >
        {/* The sky: a few hundred light-years of nothing much. */}
        <Sky w={w} h={h} />

        {/* The orbits, drawn as the tilted ellipses they are — the far half dimmer than the near. */}
        <svg className="orb-rings" width="100%" height="100%" aria-hidden>
          {specs
            .filter((s) => s.kind === 'planet')
            .map((s) => {
              const dx = s.rx * Math.cos(rot);
              const dy = s.rx * Math.sin(rot);
              const deg = (rot * 180) / Math.PI;
              const l = `${cx - dx} ${cy - dy}`;
              const r = `${cx + dx} ${cy + dy}`;
              return (
                <g key={`ring-${s.id}`}>
                  <path d={`M ${l} A ${s.rx} ${s.ry} ${deg} 0 1 ${r}`} fill="none" stroke="var(--text)" strokeOpacity="0.07" strokeDasharray="2 7" />
                  <path d={`M ${l} A ${s.rx} ${s.ry} ${deg} 0 0 ${r}`} fill="none" stroke="var(--text)" strokeOpacity="0.17" strokeDasharray="2 7" />
                </g>
              );
            })}
        </svg>

        {/* The sun. */}
        <div className="orb-me" style={{ width: centreR * 2, height: centreR * 2, left: cx - centreR, top: cy - centreR, transform: 'none', zIndex: 10 }} aria-label="You">
          <span className="orb-sun" aria-hidden />
          <span className="orb-pulse" aria-hidden />
          <span className="orb-pulse orb-pulse-2" aria-hidden />
          {me ? (
            <PersonMark name={me.person.name} color={me.person.color} size={centreR * 2 - 8} image={me.person.image} />
          ) : (
            <span className="font-semibold">You</span>
          )}
          <span className="orb-me-net num" data-sign={net > 0 ? 'up' : net < 0 ? 'down' : 'flat'}>
            {net === 0 ? 'even' : `${net > 0 ? '+' : '−'}${formatINR(Math.abs(net), { compact: true })}`}
          </span>
        </div>

        {specs.map((s) => {
          const d = s.r * 2;
          const row = s.row;
          const st = row ? stateOf(row.balanceMinor) : 'settled';
          if (s.kind === 'rock') {
            return (
              <span
                key={s.id}
                ref={(n) => {
                  if (n) nodes.current.set(s.id, n);
                  else nodes.current.delete(s.id);
                }}
                className="orb-rock"
                style={{ width: d, height: d, left: 0, top: 0, opacity: 0 }}
                aria-hidden
              />
            );
          }
          return (
            <span
              key={s.id}
              ref={(n) => {
                if (n) nodes.current.set(s.id, n);
                else nodes.current.delete(s.id);
              }}
              role="button"
              tabIndex={0}
              aria-label={`${row!.person.name}${row!.balanceMinor ? `, ${row!.balanceMinor > 0 ? 'owes you' : 'you owe'} ${formatINR(Math.abs(row!.balanceMinor))}` : ', settled'}`}
              className="orb-node"
              data-kind={s.kind}
              data-orbit-node={s.id}
              style={{ width: d, height: d, left: 0, top: 0, opacity: 0, touchAction: 'none' }}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse' && !drag.current) showCard(s, false);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'mouse' && !drag.current) hideSoon();
              }}
              onFocus={() => showCard(s, false)}
              onBlur={() => hideSoon()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onOpen(s.id, rectOf(e.currentTarget.getBoundingClientRect()));
                if (e.key === 'Escape') closeCard();
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                e.currentTarget.setPointerCapture(e.pointerId);
                const p = local(e);
                drag.current = { id: s.id, sx: p.x, sy: p.y, moved: false, lx: p.x, ly: p.y, lt: e.timeStamp, vx: 0, vy: 0 };
              }}
              onPointerMove={(e) => {
                const dr = drag.current;
                if (!dr || dr.id !== s.id) return;
                const p = local(e);
                if (!dr.moved && Math.hypot(p.x - dr.sx, p.y - dr.sy) < 6) return;
                const sim = sims.current.get(s.id)!;
                if (!dr.moved) {
                  dr.moved = true;
                  sim.held = true;
                  sim.paused = true;
                  setCard(null);
                }
                const dtp = Math.max(8, e.timeStamp - dr.lt) / 1000;
                dr.vx = dr.vx * 0.5 + ((p.x - dr.lx) / dtp) * 0.5;
                dr.vy = dr.vy * 0.5 + ((p.y - dr.ly) / dtp) * 0.5;
                dr.lx = p.x;
                dr.ly = p.y;
                dr.lt = e.timeStamp;
                sim.tx = Math.max(s.r, Math.min(w - s.r, p.x));
                sim.ty = Math.max(s.r, Math.min(h - s.r, p.y));
              }}
              onPointerUp={(e) => {
                const dr = drag.current;
                drag.current = null;
                if (!dr || dr.id !== s.id) return;
                const sim = sims.current.get(s.id)!;
                if (dr.moved) {
                  /* Let go: a throw if the pointer was still moving, a drop if it had stopped. */
                  const stale = e.timeStamp - dr.lt > 90;
                  const cap = 900;
                  const sp = Math.hypot(dr.vx, dr.vy) || 1;
                  const k = stale || reduced ? 0 : Math.min(1, cap / sp) * 0.7;
                  sim.held = false;
                  sim.paused = false;
                  sim.vx = dr.vx * k;
                  sim.vy = dr.vy * k;
                  return;
                }
                /* A tap. A mouse opens the person; a finger shows the card, pinned. */
                if (e.pointerType === 'mouse') onOpen(s.id, rectOf(e.currentTarget.getBoundingClientRect()));
                else if (card?.id === s.id && card.pinned) closeCard();
                else showCard(s, true);
              }}
              onPointerCancel={() => {
                const dr = drag.current;
                drag.current = null;
                const sim = sims.current.get(s.id);
                if (dr && sim) {
                  sim.held = false;
                  sim.paused = false;
                }
              }}
            >
              {s.kind === 'star' ? (
                <span className="orb-star" style={{ animationDelay: `${(s.phase * 1.7).toFixed(2)}s` }} />
              ) : s.kind === 'asteroid' ? (
                <span className="orb-asteroid">
                  <PersonMark name={row!.person.name} color={row!.person.color} size={d - 4} image={row!.person.image} />
                </span>
              ) : (
                <span className="orb-bubble" data-state={st}>
                  <PersonMark
                    name={row!.person.name}
                    color={row!.person.color}
                    size={d - 8}
                    state={st === 'credit' ? 'credit' : st === 'debit' ? 'debit' : undefined}
                    image={row!.person.image}
                  />
                  <span className="orb-amt num" data-state={st}>
                    {formatINR(Math.abs(row!.balanceMinor), { compact: true })}
                  </span>
                  {s.r >= 27 * scale && <span className="orb-name">{row!.person.name.split(' ')[0]}</span>}
                </span>
              )}
            </span>
          );
        })}

        {card && cardRow && (
          <OrbitCard
            row={cardRow}
            anchor={card}
            boxW={w}
            boxH={h}
            onEnter={cancelHide}
            onLeave={() => !card.pinned && hideSoon()}
            onOpen={() => {
              const n = nodes.current.get(card.id);
              onOpen(card.id, n ? rectOf(n.getBoundingClientRect()) : undefined);
            }}
            onAct={() => {
              closeCard();
              onAct(cardRow);
            }}
            onClose={closeCard}
          />
        )}
      </div>

      <div className="orb-legend">
        <span><i data-state="credit" /> owes you · anticlockwise</span>
        <span><i data-state="debit" /> you owe · clockwise</span>
        <span><i data-state="belt" /> asteroid belt: settled</span>
        <span><i data-state="star" /> stars: never dealt</span>
        <span className="orb-hint">Hover for details · drag to throw — they return to orbit</span>
      </div>
    </div>
  );
}

/** A fixed field of faint stars behind everything, some of which twinkle. */
function Sky({ w, h }: { w: number; h: number }) {
  const stars = useMemo(() => {
    const g = rng('sky');
    return Array.from({ length: 64 }, () => ({ x: g() * 100, y: g() * 100, r: 0.5 + g() * 1.1, t: g() < 0.35, d: g() * 5 }));
  }, []);
  if (!w) return null;
  return (
    <svg className="orb-sky" width="100%" height="100%" aria-hidden>
      {stars.map((s, i) => (
        <circle key={i} cx={`${s.x}%`} cy={`${s.y}%`} r={s.r} fill="var(--text)" opacity={0.3} className={s.t ? 'orb-twinkle' : undefined} style={{ animationDelay: `${s.d}s` }} />
      ))}
      <rect width="100%" height={h} fill="none" />
    </svg>
  );
}

type History = {
  entries: { id: string; direction: 'out' | 'in'; amountMinor: number; entryDate: string; note: string | null; runningBalanceMinor: number }[];
};

/** Who this is, what is open, and how it got there. */
function OrbitCard({
  row,
  anchor,
  boxW,
  boxH,
  onEnter,
  onLeave,
  onOpen,
  onAct,
  onClose,
}: {
  row: PeopleRow;
  anchor: { x: number; y: number; r: number; pinned: boolean };
  boxW: number;
  boxH: number;
  onEnter: () => void;
  onLeave: () => void;
  onOpen: () => void;
  onAct: () => void;
  onClose: () => void;
}) {
  const { person, balanceMinor, openSince } = row;
  const st = stateOf(balanceMinor);
  const { data } = useSWR<History>(`/api/ledger/person/${person.id}`);
  const entries = data?.entries.slice(0, 3) ?? [];
  const days = daysSince(openSince);
  const heat = heatOf(days);

  const CARD_W = Math.min(256, boxW - 16);
  const CARD_H = 218;
  const right = anchor.x + anchor.r + 14 + CARD_W <= boxW - 8;
  const left = Math.max(8, Math.min(boxW - CARD_W - 8, right ? anchor.x + anchor.r + 14 : anchor.x - anchor.r - 14 - CARD_W));
  const top = Math.max(8, Math.min(boxH - CARD_H - 8, anchor.y - 70));

  const tone = st === 'credit' ? 'var(--credit)' : st === 'debit' ? 'var(--rule-red)' : 'var(--text-ghost)';

  return (
    <div
      className="orb-card"
      style={{ left, top, width: CARD_W, ['--tint' as string]: tone }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2.5">
        <PersonMark name={person.name} color={person.color} size={34} state={st === 'credit' ? 'credit' : st === 'debit' ? 'debit' : undefined} image={person.image} />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold truncate">{person.name}</p>
          <p className="text-[11.5px] muted capitalize truncate">
            {st === 'settled' ? 'Settled' : st === 'credit' ? 'Owes you' : 'You owe'}
            {balanceMinor !== 0 && <span className="num"> · {formatINR(Math.abs(balanceMinor))}</span>}
            {days != null && st === 'credit' && <span className="orb-card-age" data-heat={heat}> · {ageLabel(days)}</span>}
          </p>
        </div>
        {anchor.pinned && (
          <button type="button" className="orb-card-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        )}
      </div>

      <div className="orb-card-list">
        {!data ? (
          <p className="text-[12px] muted py-2">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-[12px] muted py-2">No lending or borrowing yet.</p>
        ) : (
          entries.map((e) => (
            <div key={e.id} className="orb-card-row">
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium">{dayLabel(e.entryDate)}</span>
                <span className="block text-[10.5px] muted truncate">{e.note || (e.direction === 'out' ? 'Lent' : 'Paid back / borrowed')}</span>
              </span>
              <span className="text-right">
                <span className="num block text-[12px] font-semibold" style={{ color: e.direction === 'out' ? 'var(--rule-red)' : 'var(--credit)' }}>
                  {e.direction === 'out' ? '−' : '+'}
                  {formatINR(e.amountMinor)}
                </span>
                <span className="num block text-[10px] muted">bal {formatINR(Math.abs(e.runningBalanceMinor))}</span>
              </span>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-2.5">
        <button type="button" className="pc-tag" onClick={onOpen}>
          Details
        </button>
        <span className="flex-1" />
        {balanceMinor !== 0 && (
          <button type="button" className="pc-tag orb-card-act" data-state={st} onClick={onAct}>
            {balanceMinor > 0 ? 'Remind' : 'Settle'}
          </button>
        )}
      </div>
    </div>
  );
}
