'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { formatINR } from '@/lib/money';
import { useReducedMotion, useTween } from './motion';

/*
 * THE ORB
 * -------
 * One round figure and five small round buttons under it. The figure is the
 * answer to whichever question you last asked: what is left to spend this
 * month, or — over everything — what came in, what went out, what went into
 * investments, what was kept. The curve through it is that figure's own
 * history, so the number is never alone.
 *
 * Five answers share one place, instead of five cards each carrying a figure
 * the others also carry.
 */

export type OrbMetric = {
  key: string;
  label: string;
  /** The line under the figure — what it is, and over what. */
  sub: string;
  valueMinor: number;
  /** Oldest to newest. Fewer than two points draws no curve. */
  series: number[];
  /** One label per point of the series — a month, or a day. */
  labels?: string[];
  /** Shown under the marker when nothing is being pointed at and there are no labels. */
  chip?: string;
  glyph: string;
};

/** A smooth curve through the points — Catmull-Rom turned into cubic Béziers. */
function smooth(values: number[], w: number, h: number, pad = 10): { d: string; last: { x: number; y: number } } {
  const n = values.length;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => ({
    x: pad + (i / (n - 1)) * (w - pad * 2),
    y: h - pad - ((v - lo) / span) * (h - pad * 2),
  }));
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return { d, last: pts[n - 1] };
}

/*
 * Drawn on the reference's own canvas — origin (100, 100), 1704 × 1750 — and
 * every position below was measured from it, then turned into a percentage.
 *
 *   body     a circle of radius 835 cut flat across its lower part, which leaves
 *            two rounded ears, plus a smaller circle of radius 640 whose bottom
 *            hangs below the cut; melted into one outline, so the valleys
 *            between ear and lobe are real fillets
 *   ring     dashed, the radius of the inner circle, the badge on its top
 *   curve    a thick wave; a marker on it, a short reading under the marker,
 *            the stretch around the marker in a green that deepens towards it
 *   figure   a small raised ₹, large digits, the label under them
 *   buttons  five soft blobs on an arc below the base, the active one a pill
 */
const O = { x: 100, y: 100, w: 1704, h: 1760 };
const X = (v: number) => ((v - O.x) / O.w) * 100;
const Y = (v: number) => ((v - O.y) / O.h) * 100;
/* The buttons live on one circle, concentric with the body, and the active one
   is a curved band along that circle — so it grows round the curve, not up it. */
const ARC = { cx: 950, cy: 930, r: 780 };
/** The body: a true circle. The buttons are cut into its lower edge, one scallop each. */
const BODY_R = 800;
const NOTCH = 16; // clear space between a button and the body it sits in, in canvas units
const BLOB = 12; // cqw — the thickness of every button, and the width of a resting one
const BAND = 10.4; // cqw — the active band is a touch slimmer, as in the reference
const H_REST = 0.7; // half-angle of a resting button's arc, degrees — a slightly stretched blob
const H_ON = 8.4; // half-angle of the active band
const GAP_DEG = 4.2; // clear space between neighbours

/** The whole length a button covers along the circle, in degrees: its arc plus its thickness. */
const spanDeg = (thickCqw: number, h: number) => ((thickCqw / 100) * O.w) / ARC.r * (180 / Math.PI) + 2 * h;

/** Where each button sits, in degrees about the circle (90 is straight down), and its half-angle. */
function arcLayout(count: number, active: number): { c: number; h: number }[] {
  const items = Array.from({ length: count }, (_, i) => {
    const h = i === active ? H_ON : H_REST;
    return { h, w: spanDeg(i === active ? BAND : BLOB, h) };
  });
  const total = items.reduce((t, it) => t + it.w, 0) + GAP_DEG * (count - 1);
  let theta = 90 + total / 2; // the leftmost edge
  return items.map((it) => {
    const c = theta - it.w / 2;
    theta -= it.w + GAP_DEG;
    return { c, h: it.h };
  });
}
const polar = (deg: number) => ({
  x: ARC.cx + ARC.r * Math.cos((deg * Math.PI) / 180),
  y: ARC.cy + ARC.r * Math.sin((deg * Math.PI) / 180),
});
function arcPath(c: number, h: number): string {
  const a = polar(c + h);
  const b = polar(c - h);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}A${ARC.r} ${ARC.r} 0 0 0 ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}
const CURVE = { left: X(370), top: Y(630), width: ((1420 - 370) / O.w) * 100, height: ((970 - 630) / O.h) * 100 };

export function HomeOrb({ metrics, initial = 0 }: { metrics: OrbMetric[]; initial?: number }) {
  const [active, setActive] = useState(initial);
  const [point, setPoint] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');
  const scrub = useRef<HTMLDivElement>(null);
  const m = metrics[Math.min(active, metrics.length - 1)];
  const shown = useTween(m?.valueMinor ?? 0);
  useEffect(() => setPoint(null), [active]);

  /* The buttons glide round the circle to their new places. */
  const reduced = useReducedMotion();
  const count = metrics.length;
  const target = arcLayout(count, active);
  const targetKey = target.map((t) => `${t.c.toFixed(2)}:${t.h}`).join('|');
  const cur = useRef(target);
  const [, repaint] = useState(0);
  useEffect(() => {
    if (reduced || cur.current.length !== target.length) {
      cur.current = target;
      repaint((n) => n + 1);
      return;
    }
    let raf = 0;
    const step = () => {
      let moving = false;
      cur.current = cur.current.map((c, i) => {
        const t = target[i];
        if (Math.abs(t.c - c.c) > 0.03 || Math.abs(t.h - c.h) > 0.03) {
          moving = true;
          return { c: c.c + (t.c - c.c) * 0.2, h: c.h + (t.h - c.h) * 0.2 };
        }
        return t;
      });
      repaint((n) => n + 1);
      if (moving) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the target moves
  }, [targetKey, reduced]);
  if (!m) return null;

  const W = 300;
  const H = 100;
  const n = m.series.length;
  const curve = n >= 2 ? smooth(m.series, W, H, 14) : null;
  const at = n >= 2 ? Math.min(point ?? n - 1, n - 1) : 0;
  const negative = m.valueMinor < 0;
  const digits = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.abs(Math.round(shown / 100)));

  /* the marker sits on the curve at the chosen point */
  const lo = n >= 2 ? Math.min(...m.series) : 0;
  const hi = n >= 2 ? Math.max(...m.series) : 1;
  const px = n >= 2 ? 14 + (at / (n - 1)) * (W - 28) : W / 2;
  const py = n >= 2 ? H - 14 - ((m.series[at] - lo) / (hi - lo || 1)) * (H - 28) : H / 2;
  const dotLeft = CURVE.left + (px / W) * CURVE.width;
  const dotTop = CURVE.top + (py / H) * CURVE.height;

  /* the stretch in colour: two points either side of the marker */
  const from = n >= 2 ? Math.max(0, at - 2) / (n - 1) : 0;
  const to = n >= 2 ? Math.min(n - 1, at + 2) / (n - 1) : 1;
  const readout =
    n >= 2 && m.labels?.[at] ? `${m.labels[at]} · ${formatINR(m.series[at], { compact: true })}` : m.chip;

  const pick = (clientX: number) => {
    const el = scrub.current;
    if (!el || n < 2) return;
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setPoint(Math.round(f * (n - 1)));
  };

  const k = metrics.length;

  return (
    <div className="ho" role="group" aria-label="Your money at a glance">
      <span className="ho-glow" aria-hidden />

      <svg className="ho-body" viewBox={`${O.x} ${O.y} ${O.w} ${O.h}`} aria-hidden>
        <defs>
          {/* The scallops: each button, a little larger than itself, is cut out of the circle.
              They are the same strokes the buttons are drawn with, so they follow them as they move. */}
          <mask id={`${uid}-notch`} maskUnits="userSpaceOnUse" x={O.x} y={O.y} width={O.w} height={O.h}>
            <rect x={O.x} y={O.y} width={O.w} height={O.h} fill="#fff" />
            {cur.current.map((p, i) => (
              <path
                key={i}
                d={arcPath(p.c, Math.max(0.05, p.h))}
                fill="none"
                stroke="#000"
                strokeLinecap="round"
                strokeWidth={((i === active ? BAND : BLOB) / 100) * O.w + 7 + NOTCH * 2}
              />
            ))}
          </mask>
          <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--ho-fill1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--ho-fill2)' }} />
          </linearGradient>
          <linearGradient id={`${uid}-ring`} gradientUnits="userSpaceOnUse" x1="0" y1="1280" x2="0" y2="1000">
            <stop offset="0" style={{ stopColor: 'var(--ho-ringc)', stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: 'var(--ho-ringc)', stopOpacity: 'var(--ho-ringo)' as unknown as number }} />
          </linearGradient>
        </defs>
        <g mask={`url(#${uid}-notch)`}>
          <circle cx={ARC.cx} cy={ARC.cy} r={BODY_R} fill={`url(#${uid}-fill)`} />
          {/* a razor-thin rim, cut by the same scallops */}
          <circle cx={ARC.cx} cy={ARC.cy} r={BODY_R - 1.5} fill="none" style={{ stroke: 'var(--ho-rimc)' }} strokeWidth="3" />
        </g>
        {/* the guide: an arc over the top, from lower left to lower right, fading at its ends */}
        <path
          d="M404 1263A640 640 0 1 1 1496 1263"
          fill="none"
          stroke={`url(#${uid}-ring)`}
          strokeWidth="5"
          strokeDasharray="38 30"
          strokeLinecap="round"
        />
      </svg>
      <span className="ho-dots" aria-hidden />

      <span className="ho-badge" aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d={m.glyph} />
        </svg>
      </span>

      {curve && (
        <svg
          key={`${m.key}-curve`}
          className="ho-curve"
          viewBox={`0 0 ${W} ${H}`}
          data-end={at >= n - 1 || undefined}
          aria-hidden
        >
          <defs>
            <linearGradient id={`${uid}-g`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" style={{ stopColor: 'var(--ho-g1)' }} />
              <stop offset=".5" style={{ stopColor: 'var(--ho-g2)' }} />
              <stop offset="1" style={{ stopColor: 'var(--ho-g1)' }} />
            </linearGradient>
          </defs>
          <path d={curve.d} fill="none" style={{ stroke: 'var(--ho-curve-dim)' }} strokeWidth="5.6" strokeLinecap="round" />
          <path
            d={curve.d}
            fill="none"
            stroke={`url(#${uid}-g)`}
            strokeWidth="5.6"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray={`${Math.max(0.02, to - from)} 2`}
            strokeDashoffset={-from}
            className="ho-line"
          />
        </svg>
      )}
      {curve && (
        <div
          ref={scrub}
          className="ho-scrub"
          style={{ left: `${CURVE.left}%`, top: `${CURVE.top - 3}%`, width: `${CURVE.width}%`, height: `${CURVE.height + 12}%` }}
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            pick(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons || e.pointerType === 'mouse') pick(e.clientX);
          }}
          onPointerLeave={() => setPoint(null)}
          role="slider"
          tabIndex={0}
          aria-label={`${m.label} over time`}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={at}
          aria-valuetext={readout}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setPoint(Math.min(n - 1, at + 1));
            if (e.key === 'ArrowLeft') setPoint(Math.max(0, at - 1));
          }}
        />
      )}
      {curve && <span className="ho-halo" style={{ left: `${dotLeft}%`, top: `${dotTop}%` }} aria-hidden />}
      {curve && <span className="ho-dot" style={{ left: `${dotLeft}%`, top: `${dotTop}%` }} aria-hidden />}
      {curve && readout && (
        <span className="ho-chip num" style={{ left: `${Math.max(20, Math.min(80, dotLeft))}%`, top: `${dotTop + 5.6}%` }}>
          {readout}
        </span>
      )}

      <p key={`${m.key}-fig`} className="ho-fig num" style={negative ? { color: 'var(--rule-red)' } : undefined} aria-live="polite">
        <sup className="ho-cur">{negative ? '−₹' : '₹'}</sup>
        {digits}
      </p>
      <p className="ho-label">{m.label}</p>

      {/* The buttons: drawn as strokes along one circle — a resting one is a short
          stroke with round ends, the active one a long one, so it is a band that
          follows the curve of the body. */}
      <svg className="ho-arcs" viewBox={`${O.x} ${O.y} ${O.w} ${O.h}`} aria-hidden>
        <defs>
          <linearGradient id={`${uid}-pod`} gradientUnits="userSpaceOnUse" x1="0" y1="1360" x2="0" y2="1780">
            <stop offset="0" style={{ stopColor: 'var(--ho-pod1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--ho-pod2)' }} />
          </linearGradient>
          <linearGradient id={`${uid}-on`} gradientUnits="userSpaceOnUse" x1="300" y1="0" x2="1600" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--ho-on1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--ho-on2)' }} />
          </linearGradient>
        </defs>
        {cur.current.map((p, i) => (
          <path
            key={`${metrics[i]?.key ?? i}-edge`}
            d={arcPath(p.c, Math.max(0.05, p.h))}
            fill="none"
            strokeLinecap="round"
            strokeWidth={((i === active ? BAND : BLOB) / 100) * O.w + 7}
            style={{ stroke: i === active ? 'var(--ho-on-edge)' : 'var(--ho-sat-edge)' }}
          />
        ))}
        {cur.current.map((p, i) => (
          <path
            key={metrics[i]?.key ?? i}
            d={arcPath(p.c, Math.max(0.05, p.h))}
            fill="none"
            strokeLinecap="round"
            strokeWidth={((i === active ? BAND : BLOB) / 100) * O.w}
            className={i === active ? 'ho-arc-on' : undefined}
            style={{ stroke: i === active ? `url(#${uid}-on)` : `url(#${uid}-pod)` }}
          />
        ))}
      </svg>
      <div className="ho-sats" role="tablist" aria-label="Choose a figure">
        {metrics.map((x, i) => {
          const p = cur.current[i] ?? target[i];
          const at = polar(p.c);
          const on = i === active;
          return (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={on}
              aria-label={x.label}
              title={x.label}
              className="ho-sat"
              data-on={on || undefined}
              style={{ left: `${X(at.x)}%`, top: `${Y(at.y)}%`, width: `${on ? 21 : BLOB}cqw` }}
              onClick={() => setActive(i)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') setActive((a) => Math.min(count - 1, a + 1));
                if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, a - 1));
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={x.glyph} />
              </svg>
            </button>
          );
        })}
      </div>
      <p className="ho-caption">{m.sub}</p>
    </div>
  );
}
