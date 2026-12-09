# Performance notes

Most of the slowness is distance: the database (Neon, us-east-1) and the Vercel functions (iad1) are in the US.

## What the app does about it
- Pages are static; `src/proxy.ts` does the login check at the edge.
- Requests made together are batched into one `POST /api/batch`.
- Last visit's data is kept in localStorage and shown instantly (cleared on login/logout).
- Photos are served from `/api/img/<id>` and cached by the browser.
- `/api/health` is pinged every 4 min while the app is open, and every 5 min by `.github/workflows/keepwarm.yml`, so Neon free never sleeps.

## Optional: move the database closer (biggest remaining win)
1. Neon console → new project in the nearest region (e.g. AWS Asia Pacific – Singapore, `ap-southeast-1`).
2. `pg_dump "$OLD_DIRECT_URL" > dump.sql` then `psql "$NEW_DIRECT_URL" < dump.sql`.
3. Replace `DATABASE_URL` (the pooled URL) in Vercel env vars and redeploy.
4. Add `{ "regions": ["sin1"] }` to `vercel.json` so functions sit next to the database.
