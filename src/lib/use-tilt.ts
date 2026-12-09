'use client';

import { useEffect, useRef } from 'react';

/**
 * Phone tilt as a CSS variable on one element. Anything inside reads
 * `--tilt`, so a single listener moves it all and nothing re-renders. iOS
 * asks for permission with a tap; Android and desktops with a gyroscope just
 * start. With no sensor, or reduced motion, it simply stays level.
 */
export function useTilt(reduced: boolean) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node || reduced || typeof window === 'undefined') return;
    type DOE = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
    const DO = (window as unknown as { DeviceOrientationEvent?: DOE }).DeviceOrientationEvent;
    if (!DO) return;

    let target = 0;
    let cur = 0;
    let raf = 0;
    let listening = false;
    const loop = () => {
      /* A spring, so the surface sloshes past level and settles. */
      cur += (target - cur) * 0.12;
      node.style.setProperty('--tilt', `${cur.toFixed(2)}deg`);
      raf = Math.abs(target - cur) > 0.02 ? requestAnimationFrame(loop) : 0;
    };
    const onOri = (e: DeviceOrientationEvent) => {
      const g = e.gamma ?? 0;
      target = Math.max(-24, Math.min(24, g * 0.6));
      if (!raf) raf = requestAnimationFrame(loop);
    };
    const listen = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('deviceorientation', onOri);
    };
    const ask = async () => {
      try {
        if ((await DO.requestPermission?.()) === 'granted') listen();
      } catch {
        /* declined */
      }
    };
    if (typeof DO.requestPermission === 'function') window.addEventListener('pointerdown', ask, { once: true });
    else listen();
    return () => {
      window.removeEventListener('pointerdown', ask);
      window.removeEventListener('deviceorientation', onOri);
      cancelAnimationFrame(raf);
    };
  }, [reduced]);
  return el;
}

