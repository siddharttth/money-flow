import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { categories, people } from '@/db/schema';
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
  /* Names picked in the Shortcut: a list, or the same list flattened into lines. None = just you. */
  people: z.union([z.string(), z.array(z.string())]).optional().nullable(),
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

    const wanted = [input.people ?? []].flat().flatMap((v) => v.split(/[\n,]/)).map((v) => v.trim()).filter(Boolean);
    let tagged: { id: string; name: string; isSelf: boolean }[] = [];
    if (wanted.length) {
      const all = await db
        .select({ id: people.id, name: people.name, isSelf: people.isSelf })
        .from(people)
        .where(and(eq(people.userId, u.id), eq(people.isActive, true)));
      tagged = wanted.map((w) => {
        const hit = all.find((p) => p.name.toLowerCase() === w.toLowerCase()) ?? (w.toLowerCase() === 'me' ? all.find((p) => p.isSelf) : undefined);
        if (!hit) throw new ApiError(422, `Nobody called "${w}"`);
        return hit;
      });
    }

    await createExpense(u.id, {
      amount: input.amount,
      categoryId: cat.id,
      expenseDate: input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : today(),
      note: input.note || null,
      personIds: tagged.map((p) => p.id),
    } as never);

    const shown = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(input.amount);
    const others = tagged.filter((p) => !p.isSelf).map((p) => p.name);
    const withWho = others.length ? ` · ${tagged.some((p) => p.isSelf) ? 'with' : 'on'} ${others.join(', ')}` : '';
    return Response.json({ message: `Logged ₹${shown} · ${cat.name}${withWho}` }, { status: 201 });
  } catch (e) {
    return toErrorResponse(e);
  }
}
