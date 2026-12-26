# Demo deploy checklist (Vercel + external Postgres)

Status: **deployed as a demo** at https://commerce-digitechzo.vercel.app (Vercel Hobby + Neon Free, founder-created database). Current version: commit `90f0d63`, deployed 2026-12-26 (deployment `dpl_5MWwL4qZakJDYh43pSHaotx8krF3`). Vercel Authentication is ON.

Verified on the live host: `/api/health` ok with database ok (start-up migrations ran), `/login` and `/signup` render the new version, no runtime errors. The upgrade was rehearsed first on a throwaway PostgreSQL holding data made by the old version (`a99146b`): the old account signed in, its store pages opened, a new sign-up worked.
NOT VERIFIED on the live host: submitting sign-up, creating a store, checkout, photo upload, mobile view, speed (functions in iad1).

How it was deployed: Vercel's GitHub connection fails for this repository (`git_info_fail`; the project is not Git-linked and no GitHub account is visible to it), so pushes do NOT deploy. The deployment sends a two-file stub (`package.json`, `vercel.json`) whose install command downloads the exact commit from the public GitHub repository and runs `npm ci`. This stops working if the repository becomes private; then reconnect GitHub in Vercel project settings.

Not set on the demo: `EMAIL_PROVIDER` (no email: confirmation, password reset, invitations), `INTEGRATION_CREDENTIALS_KEY` (merchant AI keys and WooCommerce credentials cannot be saved), `GEMINI_API_KEY`. Vercel limits request bodies to about 4.5 MB, so photos above that fail although the app allows 8 MB. The sample store is not seeded.

| # | Item | Detail |
|---|---|---|
| 1 | Database | Neon via Vercel Storage (Free). `DATABASE_URL` (pooled) at runtime, `DATABASE_URL_UNPOOLED` for migrations only. Any Postgres works. Use a **session-mode pooler** URL (supports the migration advisory lock; direct Supabase hosts are IPv6-only on the free plan). PGlite does not work on serverless. |
| 2 | Env vars (Production) | `DATABASE_URL` (postgres://), `APP_URL` (https, the Vercel URL), `STORE_ROOT_DOMAIN` (required by `src/server/config.ts`; use the Vercel host, path mode is used). Leave `ALLOW_FAKE_PAYMENTS` unset: demo is COD only. |
| 3 | Storefront URL | `*.vercel.app` has no wildcard subdomains, so the demo is reached at `/s/<slug>`. `<slug>.domain` and custom domains wait for the hosting/domain decision (D-01, D-12). |
| 4 | Seed | `DATABASE_URL=... DEMO_EMAIL=... DEMO_PASSWORD=... npx tsx scripts/seed-demo.ts` once. Synthetic store, 3 products, COD, honest publish path. Password is printed once if not supplied. Never commit it. |
| 5 | Worker | `POST /api/internal/worker-tick` is secret-protected; no scheduler is wired on Vercel yet, so automations will not run in the demo. |
| 6 | Cost | Vercel Hobby is non-commercial; database may bill (Supabase free org already has 2 active projects). Founder approves first. |
| 7 | Custom-domain routing ON | When `STORE_DOMAIN_TARGET` / custom-domain routing is on, ONLY the `APP_URL` host is exempt and served as the app. Any other hostname that reaches the deployment (the hosting provider's default URL such as `*.vercel.app` when `APP_URL` is a custom host, or a `www` alias of the app host) is treated as a store domain, rewritten to `/d/<host>` and answers 404. Point only the `APP_URL` host and verified store domains at the deployment, or add the alias as a redirect at the DNS/hosting layer. |

Verified locally (PGlite, in-memory): the seed runs and publishes the store through the same rules as the UI.
