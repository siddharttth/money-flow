'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A screen rectangle, in the units getBoundingClientRect reports. */
export type Origin = { x: number; y: number; w: number; h: number };

export const rectOf = (r: DOMRect): Origin => ({ x: r.left, y: r.top, w: r.width, h: r.height });

/**
 * One element carried from where it was to where it is going — a planet to a
 * panel's header, and back. It is drawn at its destination and played from the
 * origin (a FLIP), above everything, so it can cross the panel as it slides.
 */
export function FlyAvatar({
  from,
  to,
  onDone,
  children,
  duration = 480,
}: {
  from: Origin;
  to: Origin;
  onDone: () => void;
  children: ReactNode;
  duration?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const anim = el.animate(
      [
        { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})` },
        { transform: 'none' },
      ],
      { duration, easing: 'cubic-bezier(0.34, 1.16, 0.5, 1)', fill: 'both' },
    );
    anim.onfinish = () => done.current();
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the endpoints it was mounted with
  }, []);

  return createPortal(
    <div
      ref={ref}
      aria-hidden
      className="fixed pointer-events-none"
      style={{ left: to.x, top: to.y, width: to.w, height: to.h, transformOrigin: 'top left', zIndex: 90 }}
    >
      {children}
    </div>,
    document.body,
  );
}
