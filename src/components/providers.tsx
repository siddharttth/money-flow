'use client';

import { SWRConfig, useSWRConfig } from 'swr';
import { fetcher } from '@/lib/client';
import { trackFetch } from './motion';
import { ReactNode, useEffect, useLayoutEffect } from 'react';

/*
 * One saved copy per deploy. An answer saved by an older build can be missing a field the new
 * code does arithmetic with — that put "₹NaN" on Home — so a new build starts clean.
 */
const CACHE_KEY = `mf-swr-cache-${process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev'}`;
const MAX_ENTRY = 150_000;
const MAX_TOTAL = 2_500_000;

/** Forget what was kept for the next visit — on sign-in and sign-out, so nobody sees another account's figures. */
export function clearPersistedCache() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('mf-swr-cache')) localStorage.removeItem(k);
  } catch {}
}

/**
 * Last visit's answers, put back on screen at once while fresh ones load. Saved when the tab is
 * hidden or closed. Stale data is replaced by the normal revalidation straight after.
 */
function Persist() {
  const { cache, mutate } = useSWRConfig();
  /*
   * A LAYOUT effect, and this component sits first: SWR starts its fetches in layout effects, and
   * seeding the cache after one has started makes SWR throw that fresh answer away — leaving last
   * visit's figures on screen for good. Seeded first, the fetch replaces them as it should.
   */
  useLayoutEffect(() => {
    try {
      /* Copies left by earlier builds are dead weight. */
      for (const k of Object.keys(localStorage)) if (k.startsWith('mf-swr-cache') && k !== CACHE_KEY) localStorage.removeItem(k);
      const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of Object.entries(saved)) void mutate(k, v, { revalidate: false });
    } catch {}
  }, [mutate]);
  useEffect(() => {
    const save = () => {
      try {
        const out: Record<string, unknown> = {};
        let total = 0;
        for (const k of (cache as Map<string, unknown>).keys()) {
          if (!k.startsWith('/api/') || k.startsWith('$')) continue;
          const d = (cache.get(k) as { data?: unknown } | undefined)?.data;
          if (d === undefined) continue;
          const str = JSON.stringify(d);
          if (str.length > MAX_ENTRY || total + str.length > MAX_TOTAL) continue;
          total += str.length;
          out[k] = d;
        }
        localStorage.setItem(CACHE_KEY, JSON.stringify(out));
      } catch {}
    };
    const onVis = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', save);
    /* Keep the free database awake while the app is open: it sleeps after ~5 idle minutes. */
    const ping = setInterval(() => { if (document.visibilityState === 'visible') fetch('/api/health', { cache: 'no-store' }).catch(() => {}); }, 4 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', save);
      clearInterval(ping);
    };
  }, [cache, mutate]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  /*
   * iOS Safari only treats an element as tappable — painting the tap
   * highlight, applying :active — if a touch listener is actually attached to
   * it or an ancestor. React attaches everything at the root container, not on
   * the elements, so rows and cards read as inert: the tap worked, but nothing
   * on screen acknowledged it, and people tapped again.
   *
   * One empty listener on the document restores it for every descendant. It is
   * passive and does nothing, so it costs nothing.
   */
  useEffect(() => {
    const noop = () => {};
    document.addEventListener('touchstart', noop, { passive: true });
    return () => document.removeEventListener('touchstart', noop);
  }, []);

  return (
    <SWRConfig
      value={{
        /* Counted, so a figure can tell the page arriving from a real change. */
        fetcher: (url: string) => trackFetch(fetcher(url)),
        revalidateOnFocus: false,
        shouldRetryOnError: false,
        dedupingInterval: 2000,
        /*
         * Hold the last month's figures on screen while the next month loads.
         * Without this, stepping the month picker blanked every card to a
         * skeleton and back on each tap — which on a phone reads as the app
         * lurching rather than responding.
         */
        keepPreviousData: true,
      }}
    >
      <Persist />
      {children}
    </SWRConfig>
  );
}
