import { db } from '@/db';
import { categories, expenses } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { ApiError, ok, parseBody, withAuth } from '@/lib/api';
import { z } from 'zod';

type Ctx = { params: Promise<{ id: string }> };

const mergeSchema = z.object({ intoId: z.string().uuid() });

/**
 * Folding one income source into another.
 *
 * Every payment filed under the first moves to the second — soft-deleted ones
 * included, so an Undo still lands somewhere real — and then the emptied source
 * is deleted outright, which is what frees its name. Income sources only: for
 * spending, two categories are two budgets, and merging them would silently
 * change what a month cost per category.
 */
export const POST = withAuth<Ctx>(async (req, session, { params }) => {
  const { id } = await params;
  const { intoId } = await parseBody(req, mergeSchema);
  if (id === intoId) throw new ApiError(422, 'Pick a different source to merge into');

  const find = async (cid: string) => {
    const [row] = await db
      .select()
      .from(categories)
      .where(and(eq(categories.id, cid), eq(categories.userId, session.userId)))
      .limit(1);
    if (!row) throw new ApiError(404, 'Source not found');
    return row;
  };
  const from = await find(id);
  const into = await find(intoId);
  if (from.kind !== 'income' || into.kind !== 'income') {
    throw new ApiError(422, 'Only income sources can be merged');
  }

  const moved = await db.transaction(async (tx) => {
    const rows = await tx
      .update(expenses)
      .set({ categoryId: intoId })
      .where(and(eq(expenses.categoryId, id), eq(expenses.userId, session.userId)))
      .returning({ id: expenses.id });
    await tx.delete(categories).where(and(eq(categories.id, id), eq(categories.userId, session.userId)));
    return rows.length;
  });

  return ok({ success: true, moved, into: { id: into.id, name: into.name } });
});
