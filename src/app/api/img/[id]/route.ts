import { db } from '@/db';
import { people, categories } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { getSession } from '@/lib/auth';

/**
 * A person's or category's picture, as a real image the browser can cache.
 * Rows used to carry the picture inline as base64, which made every list answer several times
 * larger and re-sent the same photos on every request. The URL carries ?v=<length>, so a changed
 * picture is a new URL, and the answer can be kept for good.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response('Not authenticated', { status: 401 });
  const { id } = await ctx.params;

  const [p] = await db.select({ image: people.image }).from(people).where(and(eq(people.id, id), eq(people.userId, session.userId))).limit(1);
  let data = p?.image ?? null;
  if (!data) {
    const [c] = await db.select({ image: categories.image }).from(categories).where(and(eq(categories.id, id), eq(categories.userId, session.userId))).limit(1);
    data = c?.image ?? null;
  }
  const m = data?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!m) return new Response('Not found', { status: 404 });
  return new Response(Buffer.from(m[2], 'base64'), {
    headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}
