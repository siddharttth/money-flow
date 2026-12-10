import { createHash, randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';
import { ApiError } from '@/lib/api';

/**
 * A personal token for the iOS Shortcut. Shown once when made; only its hash is kept, so a
 * database leak does not leak it. It opens exactly two doors — list category and people names, add an expense —
 * and making a new one (or removing it) kills the old at once.
 */
export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => `mf_${randomBytes(24).toString('hex')}`;

export async function userFromToken(req: Request): Promise<{ id: string }> {
  const raw = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!raw) throw new ApiError(401, 'Missing token');
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.quickTokenHash, hashToken(raw))).limit(1);
  if (!u) throw new ApiError(401, 'Invalid token');
  return u;
}
