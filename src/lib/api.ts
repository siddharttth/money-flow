import { NextResponse } from 'next/server';
import { ZodError, ZodType, ZodTypeDef } from 'zod';
import { getSession, type SessionPayload } from './auth';

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/**
 * Pictures live in the rows as base64, which is most of the weight of any list. On the way out,
 * swap each for a URL of the image route (see api/img) so the browser fetches and caches it once.
 * Anything with an `id` and a data-URL `image` is a person or a category; ?v= changes with the picture.
 */
function lighten(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(lighten);
  if (v && typeof v === 'object') {
    if (v instanceof Date || typeof (v as { toJSON?: unknown }).toJSON === 'function') return v;
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) out[k] = lighten(o[k]);
    if (typeof o.id === 'string' && typeof o.image === 'string' && o.image.startsWith('data:image/')) {
      out.image = `/api/img/${o.id}?v=${o.image.length}`;
    }
    return out;
  }
  return v;
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(lighten(data), { status });
}

export function fail(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

/**
 * Wraps a route handler: enforces auth, converts thrown errors into clean JSON.
 * Every data route in the app goes through this, so an unauthenticated request
 * can never reach a query.
 */
const DEAD = new Set(['CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'CONNECT_TIMEOUT', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', '57P01']);
function isDeadConnection(err: unknown): boolean {
  for (let e: unknown = err, n = 0; e && n < 4; n++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && DEAD.has(code)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

export function withAuth<Ctx>(
  handler: (req: Request, session: SessionPayload, ctx: Ctx) => Promise<Response>,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const session = await getSession();
      if (!session) return fail(401, 'Not authenticated');
      /* Kept aside, because a body can only be read once and a retry needs it again. */
      const spare = req.method === 'GET' || req.method === 'HEAD' ? null : req.clone();
      try {
        return await handler(req, session, ctx);
      } catch (err) {
        /*
         * Vercel freezes a function between requests, and the database connections it holds die
         * while it sleeps. The first query after waking hits a dead socket and fails; the next
         * would have worked. That was the "save needs two tries". Such a failure happened before
         * the statement ran, so it is safe to run the request once more on a fresh connection.
         */
        if (!isDeadConnection(err)) throw err;
        console.warn('[api] dead database connection, retrying once');
        return await handler(spare ?? req, session, ctx);
      }
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

export function toErrorResponse(err: unknown): Response {
  if (err instanceof ZodError) {
    return fail(422, 'Validation failed', err.flatten().fieldErrors);
  }
  if (err instanceof ApiError) {
    return fail(err.status, err.message, err.details);
  }
  console.error('[api] unhandled', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  return fail(500, message);
}

/** Generic over both Zod types so schemas using `.default()` — whose input and
 *  output shapes differ — still resolve to the parsed OUTPUT type. */
export async function parseBody<Out, In>(req: Request, schema: ZodType<Out, ZodTypeDef, In>): Promise<Out> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON');
  }
  return schema.parse(raw);
}

export function query(req: Request): URLSearchParams {
  return new URL(req.url).searchParams;
}
