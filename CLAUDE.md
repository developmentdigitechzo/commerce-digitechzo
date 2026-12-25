# CLAUDE.md — DigiTechzo Commerce

**DigiTechzo Commerce — "Commerce, Connected."** A multi-tenant commerce SaaS with two equal merchant paths: *Create a New Store* (native) and *Connect Existing Store* (WooCommerce / Shopify / custom website, no migration). Both share one tenant model, event intake, automation, AI gateway and analytics foundation. Built from scratch in this repository. The founder is non-technical: report in plain business language, ask only for business/legal/budget/provider decisions.

Read before non-trivial work: [docs/STATUS.md](docs/STATUS.md) (what exists), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/BACKLOG.md](docs/BACKLOG.md), [docs/PRD_CONSOLIDATED.md](docs/PRD_CONSOLIDATED.md) (requirements + conflict log), [docs/DECISIONS.md](docs/DECISIONS.md). Founder source specs: `docs/specs/` (read-only; they are the product source of truth).

## Stack (verified in `package.json`)

Next.js 16 (App Router, React 19, server actions) · TypeScript 6 · Tailwind CSS 4 · Drizzle ORM + PostgreSQL · Zod 4 · Vitest 4 · Playwright. Node >= 22.
Database: **PGlite** (embedded Postgres, stored in `./.data/pglite`) when `DATABASE_URL` is empty; any Postgres/Supabase when `DATABASE_URL=postgres://…`. Migrations in `drizzle/` run automatically on first DB use (`createDb`). Hosting is **undecided**.

## Commands

| Purpose | Command |
|---|---|
| Dev server | `npm run dev` (http://localhost:3000) |
| Production build / start | `npm run build` / `npm start` |
| Typecheck / lint | `npm run typecheck` / `npm run lint` |
| Unit + integration tests (53 tests, in-memory PGlite, no network) | `npm test` (`npm run test:watch` while developing) |
| Same tests on a real PostgreSQL server | `TEST_PG_ADMIN_URL=postgres://… npm test` (creates one throwaway database per test file setup; use a scratch server only) |
| All static checks + tests | `npm run check` (typecheck, lint, test; does **not** run build or e2e) |
| End-to-end (desktop + mobile Chrome) | `npm run build && npm run test:e2e` — needs Playwright browsers installed (`npx playwright install chromium`); starts its own server on port 3100 with a fresh DB in `.data/e2e` |
| Generate a migration after editing a `schema*.ts` | `npm run db:generate`, review the SQL, commit `drizzle/` (including `meta/`) |
| Founder screenshots | `node scripts/screenshots.mjs` against a running server (`BASE_URL`) |

Environment: copy `.env.example` to `.env.local`. `DATABASE_URL` (empty = PGlite), `APP_URL`. Never commit `.env*` (only `.env.example`).

## Folder map

| Path | Contents |
|---|---|
| `src/app/` | Routes. `(auth)/login`, `(auth)/signup`; `app/**` authenticated merchant UI (overview, onboarding, stores, developers); `api/v1/events` public event intake; `api/app/stores/[storeId]/status` authoritative status read; `api/health` |
| `src/components/` | Shared UI: `ui.tsx` primitives, `status-badge.tsx`, `submit-button.tsx`, `credentials-panel.tsx` |
| `src/lib/` | Pure helpers: `status.ts` (status vocabulary), `format.ts`, `locale-options.ts` |
| `src/server/db/` | `schema.ts` (core tables), `schema-catalogue.ts`, `schema-automation.ts` (per-module schema files), `factory.ts` (createDb + migrate), `client.ts` (process-wide handle) |
| `src/server/modules/` | Domain services: `accounts`, `stores`, `integrations`, `events`, `audit`, `state-machines`, `errors`, `validation` |
| `src/server/tenancy/permissions.ts` | RBAC matrix, `authorize(ctx, action)`, `TenantContext` |
| `src/server/auth/session.ts` | Cookie session helpers (`requireContext`) |
| `src/server/security/` | `crypto.ts` (scrypt, sha256, tokens), `rate-limit.ts` (in-process token bucket) |
| `src/server/ai/` | AI gateway: `service`, `router`, `pricing`, `redact`, `types`, `providers/fake` (no real provider yet) |
| `src/server/assistant/` | Chat Everything assistant: `actions/*` registry (one file per module), `orchestrator`, `conversations`, `providers/*` (rules, gemini, openai-compatible, anthropic). See docs/ASSISTANT.md |
| `src/server/actions/` | Server actions (thin: resolve context, call a module, map errors to `FormState`) |
| `drizzle/` | Generated SQL migrations + snapshots |
| `tests/` | `unit/`, `integration/` (Vitest), `e2e/` (Playwright), `helpers.ts` |
| `docs/` | Documentation and `specs/` (founder specs) |

Module owners add tables to their own `schema-<module>.ts` (re-exported from `schema.ts`) so parallel work does not collide. Coordinate any edit to `schema.ts`, permissions, auth or shared UI.

## Non-negotiable rules

1. **Tenant isolation.** Every tenant-owned table has `tenant_id`; store-owned tables reference stores through the **composite FK `(tenant_id, store_id) → stores(tenant_id, id)`**. Services take a server-resolved `TenantContext`, always filter by `ctx.tenantId`, and treat another tenant's id exactly like a missing one (`not_found`). Tenant/store identity is **never** read from request bodies or the browser; the event API derives it from the API key. New tables ship with a cross-tenant test.
2. **Server-side authorization.** Every protected service function calls `authorize(ctx, action)`. Hiding a button is not authorization. New actions go in the permission matrix with a test.
3. **No secrets in code, logs, prompts, screenshots or client bundles.** Only hashes of API keys/session tokens are stored; raw secrets are shown once. AI prompts go through `redact`.
4. **Status truthfulness.** Never show success for something only queued/accepted. UI states come from persisted state; impossible transitions are rejected server-side (`state-machines.ts`). No fake metrics, fake connections, dead buttons or invented progress. Unbuilt capabilities show as "unavailable", never as complete.
5. **No paid service, subscription, upgrade or live provider without founder approval** (state purpose, fixed + variable cost, alternatives, data implications first). No real payments, live customer messaging, production deploys or destructive migrations without approval.
6. **No copying other projects.** This is a standalone product. Do not copy/import code, data, assets, copy or credentials from Zuhi Hijabs, DigiHub or any client/merchant project. Use synthetic test data. Keep the core merchant-neutral.
7. **StoreHippo is reference-only.** The PDF informed the AI capability list; never copy its text, branding, design, assets or implementation.
8. **Lean infrastructure.** Modular monolith, one Postgres, DB-backed queue. No microservices, Redis, Kafka, Elasticsearch, extra databases, local models or GPU without measured need and approval.
9. **No unsupported claims.** Do not claim certifications, uptime, customers, integrations, AI accuracy or security properties that are not implemented and tested. Brand line is exactly "Commerce, Connected."
10. **Idempotency and bounded work.** Side effects carry idempotency keys; retries are bounded; payloads, pages and concurrency have limits.

## Definition of Done

Universal standard (all modules, small features included): [docs/QUALITY_STANDARD.md](docs/QUALITY_STANDARD.md), source in `docs/specs/Universal_Product_Quality_and_Execution_Standards.md`. It adds to, never replaces, the list below.

A change is done only when all of these hold; otherwise write `NOT VERIFIED: <reason>` next to the claim.

1. Acceptance criteria from the backlog item are met, with tests (unit/integration; e2e for user journeys; tenant-isolation and permission tests where relevant).
2. **Reviewer** and **bug hunter** passes were run by **fresh agents** (not the author); findings fixed or logged.
3. Evidence shown with the command: `npm test` result, `npm run typecheck`, `npm run lint`, `npm run build` (all passing), plus `npm run test:e2e` when UI journeys changed. Paste the real summary line, not a paraphrase.
4. UI changes checked at mobile (about 390 px) and desktop widths, keyboard focus, loading/empty/error states. If no browser run happened, write `NOT VERIFIED: mobile check`.
5. Migrations generated and committed; docs and backlog status updated (`docs/BACKLOG.md`, `docs/STATUS.md`).
6. Plain-language summary for the founder: done, tested, not done, risks, decisions needed.

## Branches and commits

- Develop on the current session branch (worktree branch). Do not create PRs, push, or touch `main` unless asked.
- Small commits with an imperative subject and a short body saying what and why. Do not commit `.env*`, `.data/`, `node_modules/`, build output or screenshots (all ignored).
- Never use bare `git stash` (shared across worktrees); use a WIP commit instead.
- End commit messages with the attribution lines required by the session instructions.

## Working style

Inspect before assuming; read the code, not the plan. Prefer the smallest safe change in the existing structure. One vertical slice at a time. Do not add dependencies without need. Keep docs short: tables and IDs, no marketing prose.
