'use client';

import { useId, useRef, useState } from 'react';
import { currentMonth, monthLabel } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import type { IncomeOverview } from '@/lib/income';
import { useReducedMotion } from './motion';

/*
 * THE RIVER
 * ---------
 * Income as a flow rather than a row of slabs. Each source is a soft layer in
 * its wallet-card colour, stacked and smoothed across the months, so a good
 * month reads as the river swelling and what made it swell is the layer that
 * thickened. It is also, deliberately, the shape of the logo.
 *
 *  - A dashed floor marks what is safe to plan on (the typical month, the
 *    median — one huge month does not move it). A dot rides the river at every
 *    month: lime above the floor, quiet below.
 *  - The month still in progress is not drawn as if it had finished. The river
 *    stops at the last complete month and a dashed tail runs on to the usual
 *    figure, with a hollow dot where it should land and a solid one for what
 *    has landed so far.
 *  - Press and drag along it and a cursor follows your finger; the payslip beside
 *    this chart turns to whichever month you are on. How that month compares
 *    with the floor is said once, for the selected month, and nowhere else.
 */

const W = 1000;
const H = 200;
const BAND = 0.1;

type Seg = { id: string; name: string; color: string; minor: number };
type Col = { month: string; total: number; segs: Seg[]; isCurrent: boolean };

const short = (m: string) => monthLabel(m).split(' ')[0].slice(0, 3).toUpperCase();
const signed = (minor: number) => `${minor >= 0 ? '+' : '−'}${formatINR(Math.abs(minor), { compact: true })}`;

/** Cubic segments through the points that never overshoot them (monotone spline), as an SVG path tail. */
function curve(pts: [number, number][]): string {
  const n = pts.length;
  if (n < 2) return '';
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    m.push((pts[i + 1][1] - pts[i][1]) / (dx[i] || 1));
  }
  const t: number[] = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = '';
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + t[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

export function IncomeChart({
  data,
  month,
  onPick,
  height = 190,
  fill = false,
}: {
  data: IncomeOverview;
  month: string;
  onPick: (month: string) => void;
  /** Minimum height of the plot. */
  height?: number;
  /** Grow to fill whatever height the card around it was given. */
  fill?: boolean;
}) {
  const reduced = useReducedMotion();
  const uid = useId().replace(/:/g, '');
  const plot = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [hover, setHover] = useState<number | null>(null);

  const { series, sources, typicalMinor: typical } = data;
  const current = currentMonth();

  /* From the first month anything came in — six slots at least. */
  const firstPaid = series.findIndex((d) => d.totalMinor > 0);
  const start = firstPaid < 0 ? Math.max(0, series.length - 6) : Math.max(0, Math.min(firstPaid, series.length - 6));
  const order = [...sources].sort((a, b) => b.lifetimeMinor - a.lifetimeMinor);

  const cols: Col[] = series.slice(start).map((m) => {
    const at = series.findIndex((s) => s.month === m.month);
    const segs: Seg[] = order
      .map((s) => ({ id: s.categoryId, name: s.name, color: s.color, minor: s.series[at]?.totalMinor ?? 0 }))
      .filter((s) => s.minor > 0);
    const sum = segs.reduce((t, s) => t + s.minor, 0);
    if (m.totalMinor > sum) segs.push({ id: 'other', name: 'Other', color: 'var(--text-muted)', minor: m.totalMinor - sum });
    return { month: m.month, total: m.totalMinor, segs, isCurrent: m.month === current };
  });

  const n = cols.length;
  /* The month still arriving is not drawn as if it were finished. */
  const last = cols[n - 1];
  const inProgress = !!last && last.isCurrent && typical > last.total;
  const solid = inProgress ? n - 1 : n;

  const top = Math.max(1, typical * (1 + BAND) * 1.2, ...cols.map((c) => c.total)) * 1.1;
  const yOf = (v: number) => H - (v / top) * H;
  const xOf = (i: number) => ((i + 0.5) / n) * W;
  const pctX = (i: number) => `${((i + 0.5) / n) * 100}%`;
  const pctY = (v: number) => `${(v / top) * 100}%`;
  const lo = typical * (1 - BAND);
  const hi = typical * (1 + BAND);

  /* ---- the layers ---- */
  const layerDefs = [
    ...order.map((s) => ({ id: s.categoryId, name: s.name, color: s.color })),
    { id: 'other', name: 'Other', color: 'var(--text-muted)' },
  ].filter((l) => cols.some((c) => c.segs.some((g) => g.id === l.id)));

  const valueAt = (id: string, i: number) => cols[i].segs.find((g) => g.id === id)?.minor ?? 0;
  const cum: number[][] = [];
  layerDefs.forEach((l, k) => {
    cum.push(Array.from({ length: solid }, (_, i) => (k ? cum[k - 1][i] : 0) + valueAt(l.id, i)));
  });

  /* Flat run-ins at the edges so the river spans the plot. */
  const edgeLeft = solid > 0 ? 0 : null;
  const edgeRight = !inProgress && solid > 0 ? W : null;
  const ptsFor = (vals: number[]): [number, number][] => {
    const p: [number, number][] = vals.map((v, i) => [xOf(i), yOf(v)]);
    if (edgeLeft != null && p.length) p.unshift([edgeLeft, p[0][1]]);
    if (edgeRight != null && p.length) p.push([edgeRight, p[p.length - 1][1]]);
    return p;
  };
  const baseline: number[] = Array.from({ length: solid }, () => 0);

  const layers = layerDefs.map((l, k) => {
    const upper = ptsFor(cum[k]);
    const lower = ptsFor(k ? cum[k - 1] : baseline);
    const topCurve = upper.length > 1 ? curve(upper) : '';
    const area =
      upper.length > 1
        ? `M${upper[0][0]},${upper[0][1]}${topCurve} L${lower[lower.length - 1][0]},${lower[lower.length - 1][1]}${curve([...lower].reverse())} Z`
        : '';
    return { ...l, area, line: upper.length > 1 ? `M${upper[0][0]},${upper[0][1]}${topCurve}` : '' };
  });

  /* The dashed tail to where the month in progress should land. */
  const tail =
    inProgress && solid > 0
      ? `M${xOf(solid - 1)},${yOf(cols[solid - 1].total)} L${xOf(n - 1)},${yOf(typical)}`
      : '';

  const toneOf = (total: number): 'up' | 'down' | 'flat' => (typical <= 0 ? 'flat' : total > hi ? 'up' : total < lo ? 'down' : 'flat');

  /* ---- pointer ---- */
  function indexAt(clientX: number): number {
    const r = plot.current!.getBoundingClientRect();
    return Math.min(n - 1, Math.max(0, Math.floor(((clientX - r.left) / r.width) * n)));
  }
  function pickAt(clientX: number) {
    const i = indexAt(clientX);
    if (cols[i] && cols[i].month !== month) {
      onPick(cols[i].month);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(4);
    }
  }

  const activeIdx = Math.max(0, cols.findIndex((c) => c.month === month));
  const active = cols[activeIdx];
  const shown = hover != null ? cols[hover] : null;
  /* Anchor a floating readout to the plot's edge rather than centring it past it. */
  const alignOf = (i: number): 'start' | 'mid' | 'end' => (i <= 0 ? 'start' : i >= n - 1 ? 'end' : 'mid');

  return (
    <div className={fill ? 'flex flex-col flex-1 min-h-0' : undefined}>
      <div
        ref={plot}
        className="rv-plot"
        style={fill ? { minHeight: height, flex: '1 1 0', touchAction: 'pan-y' } : { height, touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          dragging.current = true;
          plot.current?.setPointerCapture(e.pointerId);
          pickAt(e.clientX);
          setHover(indexAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || dragging.current) setHover(indexAt(e.clientX));
          if (dragging.current) pickAt(e.clientX);
        }}
        onPointerUp={(e) => {
          dragging.current = false;
          if (e.pointerType !== 'mouse') setHover(null);
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setHover(null);
        }}
        onPointerLeave={() => {
          if (!dragging.current) setHover(null);
        }}
        role="group"
        aria-label="Income by month, by source"
      >
        {/* The floor. */}
        {typical > 0 && (
          <div className="rv-floor" style={{ bottom: pctY(typical) }} aria-hidden>
            <span>Plan on {formatINR(typical, { compact: true })}</span>
          </div>
        )}
        {[25, 50, 75].map((p) => (
          <div key={p} className="rv-grid" style={{ bottom: `${p}%` }} aria-hidden />
        ))}
        <div className="rv-base" aria-hidden />

        <svg className={reduced ? 'rv-svg' : 'rv-svg rv-reveal'} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <defs>
            {layers.map((l) => (
              <linearGradient key={l.id} id={`${uid}-${l.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={l.color} stopOpacity="0.7" />
                <stop offset="1" stopColor={l.color} stopOpacity="0.22" />
              </linearGradient>
            ))}
            <linearGradient id={`${uid}-fade`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" />
              <stop offset="0.07" stopColor="#fff" stopOpacity="1" />
              <stop offset={inProgress ? '1' : '0.93'} stopColor="#fff" stopOpacity="1" />
              <stop offset="1" stopColor="#fff" stopOpacity={inProgress ? '1' : '0'} />
            </linearGradient>
            <linearGradient id={`${uid}-clear`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="1" />
              <stop offset="0.6" stopColor="#fff" stopOpacity="0.7" />
              <stop offset="1" stopColor="#fff" stopOpacity="0.16" />
            </linearGradient>
            <mask id={`${uid}-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
              <rect x="0" y="0" width={W} height={H} fill={`url(#${uid}-fade)`} />
            </mask>
            <mask id={`${uid}-clear-mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
              <rect x="0" y="0" width={W} height={H} fill={`url(#${uid}-clear)`} />
            </mask>
          </defs>
          <g mask={`url(#${uid}-mask)`}>
            {/* The fills thin out toward the baseline, so the grid and the floor show through. */}
            <g mask={`url(#${uid}-clear-mask)`}>
              {layers.map((l) => (
                <path key={l.id} d={l.area} fill={`url(#${uid}-${l.id})`} className="rv-layer" />
              ))}
            </g>
            {layers.map((l) => (
              <path key={`${l.id}-line`} d={l.line} fill="none" stroke={l.color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" className="rv-line" />
            ))}
          </g>
          {tail && <path d={tail} fill="none" className="rv-tail" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />}
        </svg>

        {/* A dot rides the river at every month. */}
        {cols.map((c, i) => {
          if (inProgress && i === n - 1) return null;
          return (
            <span
              key={c.month}
              className="rv-dot"
              data-tone={toneOf(c.total)}
              data-active={i === activeIdx || undefined}
              style={{ left: pctX(i), bottom: pctY(c.total), animationDelay: `${300 + i * 90}ms` }}
              aria-hidden
            />
          );
        })}

        {/* The month still arriving: what has landed, and where it should land. */}
        {inProgress && (
          <>
            <span className="rv-dot rv-dot-hollow" style={{ left: pctX(n - 1), bottom: pctY(typical) }} data-active={n - 1 === activeIdx || undefined} aria-hidden />
            {last.total > 0 && (
              <span className="rv-dot" data-tone="flat" style={{ left: pctX(n - 1), bottom: pctY(last.total) }} aria-hidden />
            )}
          </>
        )}

        {/* The cursor, on the month the payslip is showing. */}
        <div className="rv-cursor" style={{ left: pctX(activeIdx) }} aria-hidden />

        {/* How that month compares with the floor — said once, here. */}
        {active && !shown && (
          <div
            className="rv-chip"
            style={{ left: pctX(activeIdx) }}
            data-align={alignOf(activeIdx)}
            data-tone={toneOf(active.total)}
          >
            <span className="num">{formatINR(active.total)}</span>
            {typical > 0 && !(inProgress && active.isCurrent) && toneOf(active.total) !== 'flat' && (
              <em className="num">{signed(active.total - typical)}</em>
            )}
            {inProgress && active.isCurrent && <em>so far</em>}
          </div>
        )}

        {shown && (
          <div className="rv-tip" style={{ left: pctX(hover!) }} data-align={alignOf(hover!)} role="status">
            <p className="rv-tip-head">
              <span>{monthLabel(shown.month)}</span>
              <span className="num">{formatINR(shown.total)}</span>
            </p>
            {shown.segs.length === 0 && <p className="rv-tip-row" style={{ opacity: 0.6 }}>Nothing received</p>}
            {shown.segs.map((g) => (
              <p key={g.id} className="rv-tip-row">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: g.color }} />
                <span className="truncate flex-1">{g.name}</span>
                <span className="num">{formatINR(g.minor)}</span>
              </p>
            ))}
            {typical > 0 && (
              <p className="rv-tip-row rv-tip-plan">
                <span className="flex-1">{inProgress && shown.isCurrent ? 'Usually' : 'vs plan'}</span>
                <span className="num">{inProgress && shown.isCurrent ? formatINR(typical) : signed(shown.total - typical)}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Month names, each a real button for the keyboard. */}
      <div className="rv-axis">
        {cols.map((c) => (
          <button
            key={c.month}
            type="button"
            data-active={c.month === month || undefined}
            aria-pressed={c.month === month}
            aria-label={`${monthLabel(c.month)}: ${formatINR(c.total)} received`}
            onClick={() => onPick(c.month)}
          >
            {short(c.month)}
            {c.isCurrent && <i aria-hidden> ·</i>}
          </button>
        ))}
      </div>

      <div className="rv-legend">
        {layerDefs.map((l) => (
          <span key={l.id}>
            <i style={{ background: l.color }} /> {l.name}
          </span>
        ))}
        {typical > 0 && (
          <span>
            <i className="rv-legend-floor" /> Plan on {formatINR(typical, { compact: true })}
          </span>
        )}
        {inProgress && (
          <span>
            <i className="rv-legend-tail" /> Still to come
          </span>
        )}
        <span className="rv-hint">Drag along the river to move the payslip</span>
      </div>
    </div>
  );
}
