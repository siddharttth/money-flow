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
export function withAuth<Ctx>(
  handler: (req: Request, session: SessionPayload, ctx: Ctx) => Promise<Response>,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      const session = await getSession();
      if (!session) return fail(401, 'Not authenticated');
      return await handler(req, session, ctx);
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
