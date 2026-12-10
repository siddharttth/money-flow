import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { categories, people } from '@/db/schema';
import { toErrorResponse } from '@/lib/api';
import { userFromToken } from '@/lib/quick-token';

export const dynamic = 'force-dynamic';

/** For the Shortcut's pickers: the categories money can be spent on, and who it can be spent on. */
export async function GET(req: Request) {
  try {
    const u = await userFromToken(req);
    const rows = await db
      .select({ name: categories.name })
      .from(categories)
      .where(and(eq(categories.userId, u.id), eq(categories.isActive, true), eq(categories.kind, 'expense')))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
    const folk = await db
      .select({ name: people.name })
      .from(people)
      .where(and(eq(people.userId, u.id), eq(people.isActive, true)))
      /* You first, so the usual answer is one tap. */
      .orderBy(desc(people.isSelf), asc(people.sortOrder), asc(people.name));
    return Response.json({ names: rows.map((r) => r.name), people: folk.map((p) => p.name) });
  } catch (e) {
    return toErrorResponse(e);
  }
}
