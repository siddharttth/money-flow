import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';
import { ok, withAuth } from '@/lib/api';
import { hashToken, newToken } from '@/lib/quick-token';

/** Signed in (cookie): see whether a token exists. */
export const GET = withAuth(async (_req, session) => {
  const [u] = await db.select({ h: users.quickTokenHash }).from(users).where(eq(users.id, session.userId)).limit(1);
  return ok({ active: !!u?.h });
});

/** Make a new token (replacing any old one). The only time it is shown. */
export const POST = withAuth(async (_req, session) => {
  const token = newToken();
  await db.update(users).set({ quickTokenHash: hashToken(token) }).where(eq(users.id, session.userId));
  return ok({ token, active: true });
});

export const DELETE = withAuth(async (_req, session) => {
  await db.update(users).set({ quickTokenHash: null }).where(eq(users.id, session.userId));
  return ok({ active: false });
});
