import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db';
import { categories, expenses, goalWithdrawals } from '@/db/schema';
import { ApiError, ok, parseBody, withAuth } from '@/lib/api';
import { withdrawSchema } from '@/lib/validation';
import { sumToMinor } from '@/lib/money';

type Ctx = { params: Promise<{ categoryId: string }> };

async function ownedGoal(userId: string, id: string) {
  const [row] = await db
    .select({ id: categories.id, targetMinor: categories.targetMinor })
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.userId, userId)))
    .limit(1);
  if (!row || row.targetMinor == null) throw new ApiError(404, 'Goal not found');
  return row;
}

/** What is in the goal right now: everything put in, less everything taken out. */
async function savedNow(userId: string, categoryId: string): Promise<number> {
  const [[dep], [out]] = await Promise.all([
    db
      .select({ s: sql<string>`COALESCE(SUM(${expenses.amountMinor}), 0)` })
      .from(expenses)
      .where(and(eq(expenses.userId, userId), eq(expenses.categoryId, categoryId), isNull(expenses.deletedAt))),
    db
      .select({ s: sql<string>`COALESCE(SUM(${goalWithdrawals.amountMinor}), 0)` })
      .from(goalWithdrawals)
      .where(
        and(eq(goalWithdrawals.userId, userId), eq(goalWithdrawals.categoryId, categoryId), isNull(goalWithdrawals.deletedAt)),
      ),
  ]);
  return sumToMinor(dep.s) - sumToMinor(out.s);
}

export const GET = withAuth<Ctx>(async (_req, session, { params }) => {
  const { categoryId } = await params;
  const rows = await db
    .select({
      id: goalWithdrawals.id,
      amountMinor: goalWithdrawals.amountMinor,
      date: goalWithdrawals.withdrawnDate,
      note: goalWithdrawals.note,
    })
    .from(goalWithdrawals)
    .where(
      and(
        eq(goalWithdrawals.userId, session.userId),
        eq(goalWithdrawals.categoryId, categoryId),
        isNull(goalWithdrawals.deletedAt),
      ),
    )
    .orderBy(desc(goalWithdrawals.withdrawnDate), desc(goalWithdrawals.createdAt))
    .limit(50);
  return ok({ items: rows });
});

export const POST = withAuth<Ctx>(async (req, session, { params }) => {
  const { categoryId } = await params;
  await ownedGoal(session.userId, categoryId);
  const input = await parseBody(req, withdrawSchema);
  const minor = Math.round(input.amount * 100);

  /* You cannot take out more than is in there. */
  const saved = await savedNow(session.userId, categoryId);
  if (minor > saved) throw new ApiError(422, `Only ₹${(saved / 100).toLocaleString('en-IN')} is saved in this goal`);

  const [row] = await db
    .insert(goalWithdrawals)
    .values({
      userId: session.userId,
      categoryId,
      amountMinor: minor,
      withdrawnDate: input.date,
      note: input.note?.trim() || null,
    })
    .returning({ id: goalWithdrawals.id });
  return ok({ id: row.id }, 201);
});
