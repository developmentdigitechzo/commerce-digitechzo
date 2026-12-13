# Demo deploy checklist (Vercel + external Postgres)

Status: **not deployed.** Nothing here has been run against Vercel or a hosted database. Needs founder approval (cost, data location).

| # | Item | Detail |
|---|---|---|
| 1 | Database | Any Postgres. Use a **session-mode pooler** URL (supports the migration advisory lock; direct Supabase hosts are IPv6-only on the free plan). PGlite does not work on serverless. |
| 2 | Env vars (Production) | `DATABASE_URL` (postgres://), `APP_URL` (https, the Vercel URL), `STORE_ROOT_DOMAIN` (required by `src/server/config.ts`; use the Vercel host, path mode is used). Leave `ALLOW_FAKE_PAYMENTS` unset: demo is COD only. |
| 3 | Storefront URL | `*.vercel.app` has no wildcard subdomains, so the demo is reached at `/s/<slug>`. `<slug>.domain` and custom domains wait for the hosting/domain decision (D-01, D-12). |
| 4 | Seed | `DATABASE_URL=... DEMO_EMAIL=... DEMO_PASSWORD=... npx tsx scripts/seed-demo.ts` once. Synthetic store, 3 products, COD, honest publish path. Password is printed once if not supplied. Never commit it. |
| 5 | Worker | `POST /api/internal/worker-tick` is secret-protected; no scheduler is wired on Vercel yet, so automations will not run in the demo. |
| 6 | Cost | Vercel Hobby is non-commercial; database may bill (Supabase free org already has 2 active projects). Founder approves first. |

Verified locally (PGlite, in-memory): the seed runs and publishes the store through the same rules as the UI.
NOT VERIFIED: any Vercel build, hosted Postgres migration, or live URL.
