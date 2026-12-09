'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';

/**
 * Slide-over inspector. Anchors right on desktop, bottom on mobile.
 *
 * Shares the hard-won mobile behaviour from Modal: sized from `visualViewport`
 * (iOS does not shrink the layout viewport for the keyboard), body pinned
 * rather than `overflow: hidden` (which iOS ignores), and scroll restored on
 * close.
 */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  glass = false,
  hero,
  exiting = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** The same glass as the popups; on a phone, a sheet with a grabber you can pull down to dismiss. */
  glass?: boolean;
  /** Replaces the plain title bar. It supplies its own close button. */
  hero?: ReactNode;
  /** Plays the way out; the caller calls onClose when it has finished. */
  exiting?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; t: number; last: number; v: number } | null>(null);
  const [area, setArea] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);

    const scrollY = window.scrollY;
    const body = document.body;
    const prev = { position: body.style.position, top: body.style.top, width: body.style.width, overflow: body.style.overflow };
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.width = '100%';
    body.style.overflow = 'hidden';

    const vv = window.visualViewport;
    /* Phones under 402pt run the page under `zoom`; the visual viewport reports
       real screen units, so divide back or the panel stops short of the edge. */
    const sync = () => {
      if (!vv) return;
      const z = parseFloat(document.documentElement.style.zoom) || 1;
      setArea({ top: vv.offsetTop / z, height: vv.height / z });
    };
    sync();
    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);

    // Move focus into the panel so Escape and tabbing behave.
    const t = setTimeout(() => panelRef.current?.focus(), 60);

    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
      setArea(null);
    };
  }, [open, onClose]);

  if (!open) return null;

  /* PULL TO DISMISS — phones only. The grabber and the hero are the handle;
     the list below keeps its own scrolling. */
  const phone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
  const dragProps = glass
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (!phone() || (e.target as HTMLElement).closest('button, a, input')) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, t: e.timeStamp, last: e.clientY, v: 0 };
        },
        onPointerMove: (e: React.PointerEvent) => {
          const d = drag.current;
          const el = panelRef.current;
          if (!d || !el) return;
          const dy = Math.max(0, e.clientY - d.y);
          d.v = (e.clientY - d.last) / Math.max(1, e.timeStamp - d.t);
          d.last = e.clientY;
          d.t = e.timeStamp;
          el.style.transition = 'none';
          el.style.transform = `translateY(${dy}px)`;
        },
        onPointerUp: (e: React.PointerEvent) => {
          const d = drag.current;
          const el = panelRef.current;
          drag.current = null;
          if (!d || !el) return;
          const dy = Math.max(0, e.clientY - d.y);
          if (dy > 120 || d.v > 0.7) {
            el.style.transition = 'transform 220ms cubic-bezier(0.4, 0, 1, 1)';
            el.style.transform = 'translateY(105%)';
            window.setTimeout(onClose, 200);
          } else {
            el.style.transition = 'transform 420ms cubic-bezier(0.34, 1.4, 0.64, 1)';
            el.style.transform = '';
          }
        },
        style: { touchAction: 'none' } as React.CSSProperties,
      }
    : {};

  return (
    <div
      className="fixed left-0 right-0 z-[60] flex items-end sm:items-stretch sm:justify-end"
      style={area ? { top: area.top, height: area.height } : { top: 0, bottom: 0 }}
    >
      <div
        className={`absolute inset-0 animate-fade ${glass ? 'glass-scrim' : 'bg-black/55 backdrop-blur-[2px]'}`}
        onClick={onClose}
        aria-hidden
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={`relative w-full sm:w-[30rem] sm:max-w-[92vw] flex flex-col outline-none ${
          exiting ? 'drawer-out' : 'animate-slide-in'
        } ${glass ? 'glass-panel glass-drawer' : ''}`}
        style={
          glass
            ? { maxHeight: '100%' }
            : { background: 'var(--surface)', borderLeft: '1px solid var(--border)', maxHeight: '100%' }
        }
      >
        {glass && (
          <div {...dragProps} className="dr-grab-zone">
            <div className="dr-grab" aria-hidden />
          </div>
        )}

        {hero ? (
          <div {...dragProps} className="shrink-0">
            {hero}
          </div>
        ) : (
          <header
            className="shrink-0 px-5 py-4 border-b flex items-start justify-between gap-3"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="min-w-0">{title}</div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="muted text-2xl leading-none w-11 h-11 -mr-2 -mt-2 shrink-0 flex items-center justify-center rounded-full hover:opacity-70 transition-opacity"
              style={{ transitionDuration: '150ms' }}
            >
              ×
            </button>
          </header>
        )}

        {subtitle}

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 safe-bottom">{children}</div>

        {footer && (
          <div className="shrink-0 border-t px-5 py-3 safe-bottom" style={{ borderColor: 'var(--border)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
