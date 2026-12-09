'use client';

/** Thin fetch wrapper — every client call goes through here so error shapes
 *  and the 401 -> /login redirect are handled in exactly one place. */

export class RequestError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });

  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    window.location.href = '/login';
    throw new RequestError(401, 'Not authenticated');
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const details = body?.details;
    const firstFieldError =
      details && typeof details === 'object'
        ? (Object.values(details as Record<string, string[]>)[0] ?? [])[0]
        : undefined;
    throw new RequestError(res.status, firstFieldError || body?.error || 'Something went wrong', details);
  }

  return body as T;
}

/*
 * Reads that start in the same breath travel together. A page mounting eight SWR hooks asks for
 * eight things in one tick; instead of eight requests, each a long round trip, they are collected
 * for a few milliseconds and sent as one. One request goes out as itself, untouched.
 */
type Waiter = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
const queue = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function toError(status: number, body: { error?: string; details?: unknown } | null) {
  return new RequestError(status, body?.error || 'Something went wrong', body?.details);
}

async function flush() {
  timer = null;
  const batch = [...queue.entries()];
  queue.clear();
  if (batch.length === 0) return;
  const settle = (key: string, ok: boolean, value: unknown) => {
    for (const w of batch.find(([k]) => k === key)?.[1] ?? []) (ok ? w.resolve : w.reject)(value);
  };
  if (batch.length === 1) {
    const [key] = batch[0];
    request(key).then((v) => settle(key, true, v), (e) => settle(key, false, e));
    return;
  }
  try {
    const out = await request<Record<string, { status: number; body: any }>>('/api/batch', {
      method: 'POST',
      body: JSON.stringify({ keys: batch.map(([k]) => k) }),
    });
    for (const [key] of batch) {
      const r = out[key];
      if (r && r.status >= 200 && r.status < 300) settle(key, true, r.body);
      else if (r && r.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
        settle(key, false, new RequestError(401, 'Not authenticated'));
      } else settle(key, false, toError(r?.status ?? 500, r?.body ?? null));
    }
  } catch (err) {
    // The batch itself failed: let each read try on its own.
    for (const [key] of batch) request(key).then((v) => settle(key, true, v), (e) => settle(key, false, e));
    void err;
  }
}

export const fetcher = <T,>(url: string) =>
  new Promise<T>((resolve, reject) => {
    const list = queue.get(url) ?? [];
    list.push({ resolve: resolve as (v: unknown) => void, reject });
    queue.set(url, list);
    if (!timer) timer = setTimeout(flush, 6);
  });

export const api = {
  get: <T,>(url: string) => request<T>(url),
  post: <T,>(url: string, body?: unknown) =>
    request<T>(url, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  patch: <T,>(url: string, body: unknown) =>
    request<T>(url, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T,>(url: string) => request<T>(url, { method: 'DELETE' }),
};

/** Builds a querystring, dropping empty values so URLs stay stable for SWR keys. */
export function qs(params: Record<string, string | number | string[] | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null || v === '') continue;
    sp.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
