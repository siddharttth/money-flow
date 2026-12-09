import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { categories } from '@/db/schema';
import { ApiError, parseBody, toErrorResponse } from '@/lib/api';
import { createExpense } from '@/lib/expenses';
import { userFromToken } from '@/lib/quick-token';

export const dynamic = 'force-dynamic';

/* Shortcuts sends whatever the person typed: "120", "120.50", sometimes as text. */
const body = z.object({
  amount: z.union([z.number(), z.string()]).transform((v) => Number(String(v).replace(/[₹,\s]/g, ''))),
  category: z.string().trim().min(1),
  note: z.string().trim().max(500).optional().nullable(),
  date: z.string().optional(),
});

/** Today in India, whatever timezone the server runs in. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export async function POST(req: Request) {
  try {
    const u = await userFromToken(req);
    const input = await parseBody(req, body);
    if (!Number.isFinite(input.amount) || input.amount <= 0) throw new ApiError(422, 'Amount must be a number above 0');

    const [cat] = await db
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .where(and(eq(categories.userId, u.id), eq(categories.isActive, true), eq(categories.kind, 'expense'), sql`lower(${categories.name}) = lower(${input.category})`))
      .limit(1);
    if (!cat) throw new ApiError(422, `No category called "${input.category}"`);

    await createExpense(u.id, {
      amount: input.amount,
      categoryId: cat.id,
      expenseDate: input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : today(),
      note: input.note || null,
      personIds: [],
    } as never);

    const shown = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(input.amount);
    return Response.json({ message: `Logged ₹${shown} · ${cat.name}` }, { status: 201 });
  } catch (e) {
    return toErrorResponse(e);
  }
}
