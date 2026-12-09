import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { categories } from '@/db/schema';
import { toErrorResponse } from '@/lib/api';
import { userFromToken } from '@/lib/quick-token';

export const dynamic = 'force-dynamic';

/** For the Shortcut's picker: the names of the categories money can be spent on. */
export async function GET(req: Request) {
  try {
    const u = await userFromToken(req);
    const rows = await db
      .select({ name: categories.name })
      .from(categories)
      .where(and(eq(categories.userId, u.id), eq(categories.isActive, true), eq(categories.kind, 'expense')))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
    return Response.json({ names: rows.map((r) => r.name) });
  } catch (e) {
    return toErrorResponse(e);
  }
}
