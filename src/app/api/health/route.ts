import { sql } from 'drizzle-orm';
import { db } from '@/db';

/**
 * A heartbeat. No session and no data: it runs one trivial query, which is enough to wake a
 * sleeping Neon database and to say how long the round trip took. Region fields are for
 * working out where function and database sit relative to each other.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const t = Date.now();
  let ok = true;
  try {
    await db.execute(sql`select 1`);
  } catch {
    ok = false;
  }
  const url = process.env.DATABASE_URL ?? '';
  const host = url.replace(/^[a-z]+:\/\/[^@]*@/, '').split(/[/:?]/)[0] ?? '';
  const dbRegion = /\.([a-z]{2}-[a-z]+-\d)\./.exec(host)?.[1] ?? 'unknown';
  return Response.json({ ok, ms: Date.now() - t, fn: process.env.VERCEL_REGION ?? 'local', db: dbRegion });
}
