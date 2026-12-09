import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { goalWithdrawals } from '@/db/schema';
import { ApiError, ok, withAuth } from '@/lib/api';

type Ctx = { params: Promise<{ id: string }> };

/** Undo a withdrawal: the money counts as saved again. */
export const DELETE = withAuth<Ctx>(async (_req, session, { params }) => {
  const { id } = await params;
  const rows = await db
    .update(goalWithdrawals)
    .set({ deletedAt: new Date() })
    .where(and(eq(goalWithdrawals.id, id), eq(goalWithdrawals.userId, session.userId), isNull(goalWithdrawals.deletedAt)))
    .returning({ id: goalWithdrawals.id });
  if (!rows.length) throw new ApiError(404, 'Withdrawal not found');
  return ok({ ok: true });
});
