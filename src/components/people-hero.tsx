'use client';

import { useEffect, useRef } from 'react';
import type { PeopleRow } from '@/lib/people-view';
import { CountMoney, useReducedMotion } from './motion';

/*
 * TWO DISCS
 * ---------
 * What people owe you, what you owe, and what that comes to — drawn to scale.
 * Each disc's AREA is its amount, so the smaller sits inside the larger, and the
 * crescent of the larger that is left over is the net. The overlap is the part
 * that cancels out. The figures themselves stand either side.
 *
 * And they can be played with. The small disc is a ball in a dish: tilt a phone
 * and it rolls downhill, lean the pointer toward one side on a laptop and it
 * rolls that way, or grab it and throw it — it bounces off the big disc's rim,
 * settles, and drifts home. The whole stage leans in 3D and the highlights slide
 * with it. Whatever it is doing, it never leaves the big disc, so the picture
 * stays true.
 */

type Side = { rows: PeopleRow[]; minor: number };

export function BalanceHero({
  net,
  receivable,
  payable,
  onLend,
  onBorrow,
}: {
  net: number;
  receivable: Side;
  payable: Side;
  onLend: () => void;
  onBorrow: () => void;
}) {
  const owed = receivable.minor;
  const owe = payable.minor;
  const max = Math.max(owed, owe);

  /* Radius as a fraction of the stage's: sqrt, so area follows the amount.
     Never a speck — an amount that exists is always a visible disc. */
  const k = (minor: number) => (minor > 0 && max > 0 ? Math.max(0.24, Math.sqrt(minor / max)) : 0);
  const kg = k(owed);
  const kc = k(owe);
  /* The smaller disc sits inside the larger, touching its edge on the side
     facing the other figure: green lives on the left, coral on the right. */
  const gx = owed >= owe ? 0 : -(kc - kg);
  const cx = owed >= owe ? kg - kc : 0;

  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const tone = net === 0 ? undefined : net > 0 ? 'var(--credit)' : 'var(--rule-red)';

  /* ---- the toy ---- */
  const reduced = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const greenEl = useRef<HTMLSpanElement>(null);
  const coralEl = useRef<HTMLSpanElement>(null);
  const sim = useRef({
    x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0,
    held: false, lx: 0, ly: 0, lt: 0,
    pointer: null as { x: number; y: number } | null,
    gyro: null as { x: number; y: number } | null,
  });

  /* Which disc is the ball: the smaller, when both exist and differ. */
  const inner: 'green' | 'coral' | null = kg > 0 && kc > 0 && kg !== kc ? (kg < kc ? 'green' : 'coral') : null;
  const kIn = inner === 'green' ? kg : kc;
  const kOut = inner === 'green' ? kc : kg;

  /* Always on. The phone's gyroscope steers the ball from the moment the page is
     up; iOS will only hand over its sensor after a tap, so the first tap anywhere
     on the page asks — and nothing more is ever shown. On a laptop the cursor
     steers it from anywhere on the page, not only over the card. */
  useEffect(() => {
    if (reduced || typeof window === 'undefined') return;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const onOri = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      /* Held at about 40° is level; tipping either way from there is the slope. */
      sim.current.gyro = { x: clamp(e.gamma / 30), y: clamp((e.beta - 40) / 30) };
    };
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    let listening = false;
    const listen = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('deviceorientation', onOri);
    };
    const ask = async () => {
      try {
        if ((await DOE?.requestPermission?.()) === 'granted') listen();
      } catch {
        /* declined */
      }
    };

    if (DOE) {
      if (typeof DOE.requestPermission === 'function') window.addEventListener('pointerdown', ask, { once: true });
      else listen();
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !stage.current) return;
      const r = stage.current.getBoundingClientRect();
      sim.current.pointer = {
        x: clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)) * 0.95,
        y: clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)) * 0.95,
      };
    };
    const onLeave = () => {
      sim.current.pointer = null;
    };
    window.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('mouseleave', onLeave);

    return () => {
      window.removeEventListener('pointerdown', ask);
      window.removeEventListener('deviceorientation', onOri);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [reduced]);

  /* The physics, written straight to the DOM — nothing here re-renders. */
  useEffect(() => {
    const el = stage.current;
    const wrap = tilt.current;
    const ball = inner === 'green' ? greenEl.current : coralEl.current;
    if (reduced || !el || !wrap) return;
    const s = sim.current;
    let raf = 0;
    let last = performance.now();
    const R = () => (el.clientWidth - 16) / 2;

    const step = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;

      /* Whichever is steering the tilt: the gyroscope, else the pointer. */
      const g = s.gyro ?? (s.held ? null : s.pointer) ?? { x: 0, y: 0 };
      const k = Math.min(1, dt * 6);
      s.tx += (g.x - s.tx) * k;
      s.ty += (g.y - s.ty) * k;

      if (ball && inner) {
        const Rp = R();
        const maxD = Math.max(0, (kOut - kIn) * Rp);
        const homeX = (inner === 'green' ? -1 : 1) * maxD;
        if (!s.held) {
          const idle = Math.hypot(s.tx, s.ty) < 0.07;
          /* Downhill, with a little rolling friction; at rest it wanders back home. */
          s.vx += (s.tx * 1150 - 2.1 * s.vx + (idle ? (homeX - s.x) * 3.4 : 0)) * dt;
          s.vy += (s.ty * 1150 - 2.1 * s.vy + (idle ? (0 - s.y) * 3.4 : 0)) * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
        }
        const d = Math.hypot(s.x, s.y);
        if (d > maxD) {
          /* The rim of the big disc: it stops there and bounces. */
          const nx = d ? s.x / d : 1;
          const ny = d ? s.y / d : 0;
          s.x = nx * maxD;
          s.y = ny * maxD;
          const vn = s.vx * nx + s.vy * ny;
          if (vn > 0) {
            s.vx -= 1.55 * vn * nx;
            s.vy -= 1.55 * vn * ny;
          }
        }
        ball.style.transform = `translate(calc(-50% + ${s.x.toFixed(2)}px), calc(-50% + ${s.y.toFixed(2)}px))`;
      }

      /* The stage leans, and the highlights slide the other way. */
      wrap.style.transform = `perspective(760px) rotateX(${(-s.ty * 11).toFixed(2)}deg) rotateY(${(s.tx * 11).toFixed(2)}deg)`;
      el.style.setProperty('--hx', `${(32 - s.tx * 22).toFixed(1)}%`);
      el.style.setProperty('--hy', `${(26 - s.ty * 22).toFixed(1)}%`);

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      if (ball) ball.style.transform = '';
      wrap.style.transform = '';
    };
  }, [inner, kIn, kOut, reduced]);

  /* Grab the ball, or just lean the stage toward the pointer. */
  const ballCentre = () => {
    const r = stage.current!.getBoundingClientRect();
    return { cx: r.left + r.width / 2 + sim.current.x, cy: r.top + r.height / 2 + sim.current.y, r };
  };
  const stageHandlers = reduced
    ? {}
    : {
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          if (!inner || !stage.current) return;
          const { cx, cy, r } = ballCentre();
          const rs = kIn * ((r.width - 16) / 2);
          if (Math.hypot(e.clientX - cx, e.clientY - cy) > rs + 10) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const s = sim.current;
          s.held = true;
          s.vx = s.vy = 0;
          s.lx = e.clientX;
          s.ly = e.clientY;
          s.lt = e.timeStamp;
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          const s = sim.current;
          const r = stage.current!.getBoundingClientRect();
          if (s.held) {
            const Rp = (r.width - 16) / 2;
            const maxD = Math.max(0, (kOut - kIn) * Rp);
            let x = e.clientX - (r.left + r.width / 2);
            let y = e.clientY - (r.top + r.height / 2);
            const d = Math.hypot(x, y);
            if (d > maxD) {
              x = (x / d) * maxD;
              y = (y / d) * maxD;
            }
            const dtp = Math.max(8, e.timeStamp - s.lt) / 1000;
            s.vx = s.vx * 0.5 + ((e.clientX - s.lx) / dtp) * 0.5;
            s.vy = s.vy * 0.5 + ((e.clientY - s.ly) / dtp) * 0.5;
            s.lx = e.clientX;
            s.ly = e.clientY;
            s.lt = e.timeStamp;
            s.x = x;
            s.y = y;
            return;
          }
        },
        onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
          const s = sim.current;
          if (!s.held) return;
          s.held = false;
          const stale = e.timeStamp - s.lt > 90;
          const cap = 1900;
          const sp = Math.hypot(s.vx, s.vy) || 1;
          const f = stale ? 0 : Math.min(1, cap / sp) * 0.85;
          s.vx *= f;
          s.vy *= f;
        },
        onPointerCancel: () => {
          sim.current.held = false;
        },
      };

  return (
    <div className={`card dc glow-card bloom-lg ${net < 0 ? 'bloom-danger' : ''}`}>
      {/* Two shortcuts, by colour and arrow alone: money out is coral and goes up and away; money in is green and comes back. */}
      <div className="dc-actions">
        <button type="button" className="dc-act" data-dir="out" onClick={onLend} aria-label="I lent money" title="I lent money">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M7 17L17 7M9 7h8v8" />
          </svg>
        </button>
        <button type="button" className="dc-act" data-dir="in" onClick={onBorrow} aria-label="I borrowed money" title="I borrowed money">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M17 7L7 17M7 9v8h8" />
          </svg>
        </button>
      </div>

      <div className="dc-fig dc-l">
        <p className="label mb-2">They owe me</p>
        <p className="num dc-amount font-bold leading-none tracking-tight" style={owed ? { color: 'var(--credit)' } : undefined}>
          <CountMoney minor={owed} />
        </p>
        <p className="muted text-[13px] mt-2.5">{receivable.rows.length ? `from ${people(receivable.rows.length)}` : 'nobody'}</p>
      </div>

      <div className="dc-mid">
        <div ref={stage} className="dc-stage" data-play={inner && !reduced ? '' : undefined} {...stageHandlers}>
          <div ref={tilt} className="dc-tilt" aria-hidden>
            <span
              ref={greenEl}
              className={`dc-disc dc-green ${inner === 'green' && !reduced ? 'dc-live' : ''}`}
              data-empty={kg === 0 || undefined}
              style={{ ['--k' as string]: kg, ['--cx' as string]: gx }}
            />
            <span
              ref={coralEl}
              className={`dc-disc dc-coral ${inner === 'coral' && !reduced ? 'dc-live' : ''}`}
              data-empty={kc === 0 || undefined}
              style={{ ['--k' as string]: kc, ['--cx' as string]: cx }}
            />
            {max === 0 && <span className="dc-square">all square</span>}
          </div>
        </div>
        <div className="dc-net">
          <p className="micro">Net</p>
          <p className="num dc-netamt font-bold leading-none tracking-tight" style={tone ? { color: tone } : undefined}>
            <CountMoney minor={Math.abs(net)} />
          </p>
          <p className="muted text-[12.5px] mt-1.5">
            {net === 0 ? (max === 0 ? 'nothing open' : 'even, both ways') : net > 0 ? 'owed to you, on balance' : 'you owe, on balance'}
          </p>
        </div>
      </div>

      <div className="dc-fig dc-r">
        <p className="label mb-2">I owe</p>
        <p className="num dc-amount font-bold leading-none tracking-tight" style={owe ? { color: 'var(--rule-red)' } : undefined}>
          <CountMoney minor={owe} />
        </p>
        <p className="muted text-[13px] mt-2.5">{payable.rows.length ? `to ${people(payable.rows.length)}` : 'nobody'}</p>
      </div>
    </div>
  );
}
