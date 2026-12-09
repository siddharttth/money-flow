import { fail, ok, toErrorResponse, withAuth } from '@/lib/api';

/**
 * ONE ROUND TRIP FOR MANY READS
 * -----------------------------
 * A page that needs eight figures used to make eight requests, and from a long way from the
 * server each request costs the same second no matter how small it is. This takes the whole
 * list in one request and answers each by calling that route's own handler in process, all at
 * once, so the browser pays for the distance once.
 *
 * Only reads, and only routes listed below — it is not a way to reach anything else.
 */

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type Route = { re: RegExp; keys: string[]; load: () => Promise<{ GET?: unknown }> };

const R = (path: string, load: Route['load']): Route => {
  const keys: string[] = [];
  const re = new RegExp(
    '^' + path.replace(/:([a-zA-Z]+)/g, (_m, k: string) => (keys.push(k), '([^/]+)')) + '$',
  );
  return { re, keys, load };
};

const ROUTES: Route[] = [
  R('/api/analytics/calendar', () => import('../analytics/calendar/route')),
  R('/api/analytics/categories', () => import('../analytics/categories/route')),
  R('/api/analytics/category-totals', () => import('../analytics/category-totals/route')),
  R('/api/analytics/daily', () => import('../analytics/daily/route')),
  R('/api/analytics/flow', () => import('../analytics/flow/route')),
  R('/api/analytics/investments', () => import('../analytics/investments/route')),
  R('/api/analytics/lifetime', () => import('../analytics/lifetime/route')),
  R('/api/analytics/people', () => import('../analytics/people/route')),
  R('/api/analytics/savings', () => import('../analytics/savings/route')),
  R('/api/analytics/summary', () => import('../analytics/summary/route')),
  R('/api/analytics/trends', () => import('../analytics/trends/route')),
  R('/api/auth/me', () => import('../auth/me/route')),
  R('/api/quick/token', () => import('../quick/token/route')),
  R('/api/categories', () => import('../categories/route')),
  R('/api/expenses', () => import('../expenses/route')),
  R('/api/funds', () => import('../funds/route')),
  R('/api/funds/:categoryId/withdrawals', () => import('../funds/[categoryId]/withdrawals/route')),
  R('/api/income', () => import('../income/route')),
  R('/api/insights/category/:id', () => import('../insights/category/[id]/route')),
  R('/api/insights/person/:id', () => import('../insights/person/[id]/route')),
  R('/api/ledger', () => import('../ledger/route')),
  R('/api/people', () => import('../people/route')),
  R('/api/people/:id/detail', () => import('../people/[id]/detail/route')),
  R('/api/plan', () => import('../plan/route')),
  R('/api/transactions', () => import('../transactions/route')),
];

const MAX_KEYS = 40;

export const POST = withAuth(async (req) => {
  let keys: unknown;
  try {
    keys = (await req.json())?.keys;
  } catch {
    return fail(400, 'Request body must be valid JSON');
  }
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_KEYS || keys.some((k) => typeof k !== 'string')) {
    return fail(400, `Send between 1 and ${MAX_KEYS} keys`);
  }

  const origin = new URL(req.url).origin;
  const entries = await Promise.all(
    (keys as string[]).map(async (key): Promise<[string, { status: number; body: unknown }]> => {
      try {
        const url = new URL(key, origin);
        if (url.origin !== origin) return [key, { status: 400, body: { error: 'Not batchable' } }];
        let hit: { route: Route; params: Record<string, string> } | null = null;
        for (const route of ROUTES) {
          const m = route.re.exec(url.pathname);
          if (m) {
            hit = { route, params: Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
            break;
          }
        }
        const handler = hit && ((await hit.route.load()).GET as Handler | undefined);
        if (!hit || !handler) return [key, { status: 404, body: { error: 'Not batchable' } }];
        const res = await handler(new Request(url, { method: 'GET', headers: req.headers }), {
          params: Promise.resolve(hit.params),
        });
        const text = await res.text();
        return [key, { status: res.status, body: text ? JSON.parse(text) : null }];
      } catch (err) {
        const res = toErrorResponse(err);
        return [key, { status: res.status, body: await res.json().catch(() => ({ error: 'Failed' })) }];
      }
    }),
  );
  return ok(Object.fromEntries(entries));
});
