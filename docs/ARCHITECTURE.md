# Architecture

What the code does today (verified by reading `src/server/**`, `drizzle/*.sql`, `tests/**`) plus clearly marked **Proposed** parts. Requirement IDs (R-…) are in [PRD_CONSOLIDATED.md](PRD_CONSOLIDATED.md), work items (BL-…) in [BACKLOG.md](BACKLOG.md), open decisions (D-…) in [DECISIONS.md](DECISIONS.md).

## 1. Overview

| Item | Today |
|---|---|
| Shape | Modular monolith: one Next.js 16 app (App Router, server actions, route handlers) plus a plain-TypeScript server layer in `src/server/` |
| Database | PostgreSQL through Drizzle. PGlite (embedded) when `DATABASE_URL` is empty; `postgres` driver (pool max 5, `prepare: false`) when set. Migrations in `drizzle/` run automatically on first DB use (`src/server/db/factory.ts`) |
| Background work | None running. A persisted `operations` table and state machine exist; no runner uses them yet (BL-PLT-02, in progress) |
| External services | None. No payment, messaging, email, storage or real AI provider is wired |
| Hosting | **Undecided** (D-01) |

## 2. Modules and boundaries

Rule: UI and route handlers call services; services take a server-resolved `TenantContext` and never trust ids from the client.

| Area | Path | Responsibility |
|---|---|---|
| DB | `src/server/db/` | `schema.ts` (all current tables), `factory.ts` (driver choice, auto-migrate), `client.ts` (shared instance). `schema-catalogue.ts` and `schema-automation.ts` are empty stubs reserved for the catalogue and automation agents |
| Accounts | `src/server/modules/accounts.ts` | sign-up, sign-in, tenant context resolution |
| Stores | `modules/stores.ts` | native store creation, checklist, publish, listing |
| Integrations | `modules/integrations.ts` | custom-website integration, API keys, rotate, disconnect, reconnect |
| Events | `modules/events.ts` | event intake, dedupe, event log read |
| Audit | `modules/audit.ts` | audit writes (no reader yet) |
| Rules | `modules/state-machines.ts`, `validation.ts`, `errors.ts` | legal transitions, input validation, typed errors |
| Tenancy | `src/server/tenancy/permissions.ts` | RBAC matrix |
| Auth | `src/server/auth/session.ts` | cookie session |
| Security | `src/server/security/` | scrypt/sha256/token helpers, in-process rate limiter |
| Actions | `src/server/actions/` | form-facing server actions returning a uniform result |
| AI | `src/server/ai/` | provider-neutral gateway (section 10) |
| UI | `src/app/` | `(auth)`, `app/` (merchant), `api/`, marketing home |

Dependency direction: `app` and `actions` -> `modules` -> `db`, `tenancy`, `security`. Modules do not import UI.

## 3. Data model (current tables)

| Table | Purpose | Key constraints |
|---|---|---|
| `users`, `sessions` | identity, session (token hash only) | unique email, stored lower-cased; sessions carry active tenant and store |
| `tenants`, `memberships` | merchant account, role per user | primary key `(tenant_id, user_id)`; membership has its own status; tenant has a status (suspension) |
| `stores` | native or connected store | unique `(tenant_id, id)`; mode native/connected |
| `integrations` | one per connected store | unique `(tenant_id, store_id, id)` and `(tenant_id, store_id)`; composite FK to stores |
| `api_keys` | hashed server keys | composite FK to integrations; partial unique index `api_keys_one_active_per_integration` where `revoked_at IS NULL` |
| `events` | accepted inbound events | unique `(store_id, event_id)`; composite FK to stores; `processing_status` stays `received` |
| `operations` | persisted job records | unique `(tenant_id, idempotency_key)` |
| `audit_logs` | who did what | tenant-scoped; summaries only |
| `ai_pricing`, `ai_tenant_limits`, `ai_usage` | AI price versions, per-tenant caps, metering ledger | `ai_usage` unique `(tenant_id, request_id)` |

Migrations: `0000_init.sql`, `0001_integrity.sql`, `0002_ai_ledger.sql` (forward-only; rollback is a restore, BL-PLT-17).

## 4. Multi-tenant model and tenant isolation

Referenced from `src/server/db/schema.ts`. Requirements: R-TEN-01, R-TEN-02.

**Rules**

1. Every tenant-owned table has a non-null `tenant_id`. Store-owned tables also have `store_id`.
2. A child row cannot point at another tenant's store: store-owned tables use a **composite foreign key** `(tenant_id, store_id) -> stores(tenant_id, id)`. `integrations` also guards `api_keys` the same way through `(tenant_id, store_id, id)`.
3. Services receive a `TenantContext { userId, tenantId, role }` resolved on the server from the session (cookie) or, for the event API, from the API key. Request bodies and URLs never choose the tenant.
4. Every query filters by `ctx.tenantId`. Ids belonging to another tenant behave exactly like missing ids (`not_found`); malformed uuids are also `not_found`.
5. Events: an API key resolves to exactly one tenant, store and integration. Bodies that carry `tenant_id` or `store_id` are rejected. The key is re-validated inside the write transaction so it serializes against revoke.
6. Suspended tenants lose their session context and have events refused.

**Not used:** Postgres row-level security. Isolation relies on composite FKs plus mandatory service filtering; RLS is an optional extra layer (BL-TEN-05, conflict C-18).

**Enforcement and proof today:** foundation tests cover cross-tenant list/read/mutate/event access (3 dedicated tests plus per-feature checks); e2e checks a foreign store URL returns 404. **Gaps:** no automated check that every new table follows the pattern (BL-TEN-06); tests run only on PGlite (BL-PLT-16).

**Checklist for any new tenant table:** `tenant_id` not null, composite FK for store scope, service function takes `TenantContext`, isolation test with two tenants, permission test per action.

## 5. Authentication and session model

| Aspect | Implementation |
|---|---|
| Password hashing | scrypt (N=16384, r=8, p=1, about 16 MiB), NFKC-normalised, min 10 chars |
| Session token | 32 random bytes in cookie `dtz_session`; DB stores only the sha256 hash |
| Cookie | httpOnly, sameSite lax, secure in production, 30-day TTL |
| Per-request checks | session valid, membership exists, tenant not suspended |
| Sign-in | same generic error for wrong password or unknown email; a hash is still computed to equalise timing |
| Throttles (in-process) | per IP: 10 burst, 1 per 6 s; per IP+email: 5 burst, 1 per 30 s. Client IP = rightmost `X-Forwarded-For` entry |
| Not built | email verification, password reset, MFA, invitations, workspace switcher, session list (BL-ACC-04..07, BL-TEN-03, BL-TEN-07) |

## 6. RBAC matrix (`src/server/tenancy/permissions.ts`)

| Action | owner | admin | manager | staff | analyst |
|---|---|---|---|---|---|
| store.read | Y | Y | Y | Y | Y |
| store.create | Y | Y | | | |
| store.update | Y | Y | Y | | |
| store.publish | Y | Y | | | |
| integration.read | Y | Y | Y | Y | Y |
| integration.manage | Y | Y | | | |
| events.read | Y | Y | Y | | Y |
| audit.read | Y | Y | | | |
| team.manage | Y | Y | | | |
| billing.manage | Y | | | | |
| ai.use | Y | Y | Y | | |
| ai.read | Y | Y | Y | | Y |
| ai.manage | Y | Y | | | |

`audit.read`, `team.manage` and `billing.manage` have no consumers yet. No platform Super Admin exists (BL-PLT-18). Roles are tenant-wide; store-scoped membership is not built (BL-TEN-04). The UI hides controls by permission, but every service call re-checks.

## 7. Event intake (`POST /api/v1/events`)

| Aspect | Behaviour |
|---|---|
| Auth | `Authorization: Bearer dtz_sk_…`; sha256 compared with `api_keys`; keys shown once |
| Body | `application/json`, max 32 KB, strict envelope: `event_id`, `event_name`, `schema_version` = 1, `occurred_at`, optional `subject {customer_id, order_id, cart_id, product_id}`, `data` |
| Allow-list | `test_event`, `product_viewed`, `search_performed`, `add_to_cart`, `remove_from_cart`, `checkout_started`, `customer_identified`, `order_created`, `payment_completed`, `order_completed`, `order_cancelled`, `refund_created` |
| Time window | not more than 5 min in the future, not older than 30 days (replay of an already accepted old event returns duplicate) |
| Hygiene | NUL characters, malformed unicode and nesting depth over 20 rejected |
| Idempotency | unique `(store_id, event_id)`; concurrent duplicates store one row |
| Responses | 202 accepted, 200 duplicate, 400 invalid, 401 bad key, 403 disconnected / suspended tenant / paused or archived store, 413 too large, 415 wrong type, 429 rate limited |
| First event | promotes integration to `connected` and store `pending_connection` -> `active` |
| Rate limits (in-process) | per IP 600 per 50 s, per key 120 per 20 s, failed auth per IP 60 per 2 s |
| Stored | source `custom_api`, trace id, `processing_status = received` |
| Not built | processing (status never leaves `received`), typed payloads per event, webhook signature framework (BL-EVT-03..05) |

Rationale: the PRD envelope wins over the Blueprint's field list (conflict C-04).

### 7a. Store connectors: WooCommerce (`src/server/connectors/`, `src/server/modules/woocommerce.ts`)

| Part | Where | Behaviour |
|---|---|---|
| Contract | `connectors/types.ts` | `StoreConnector { testConnection, fetchPage }`; Shopify/custom implement the same shape |
| Outbound HTTP | `connectors/safe-http.ts` | https only, SSRF guard after DNS (all answers public), IP pinning, no redirects, timeout, size cap, bounded retries; resolver/transport injectable (ADR-CON-4) |
| Credentials | `security/secret-box.ts`, table `integration_credentials` | AES-256-GCM, AAD `tenant:store:kind`, hint = last 4 (ADR-CON-5) |
| Connection state | `connector_connections` | site URL, last test result/reason, currency, webhook secret issued, last webhook |
| Import | `operations` kind `woocommerce.import`; worker tick step `connectorImportLimit` (default 3) | bounded resumable steps, lease-guarded writes (`locked_until` equality), progress after every page (ADR-CON-3) |
| Mirror | `connector_products`, `connector_categories`, `connector_orders` | read-only, upsert by external id, older copies never overwrite newer (ADR-CON-1) |
| Webhooks | `POST /api/v1/connectors/woocommerce/webhooks/{site id}`, ledger `connector_webhook_deliveries` | signature, idempotency, order events into `events` (source `woocommerce_webhook`) (ADR-CON-6) |
| Permissions | `integration.manage` (connect, keys, test, webhook secret, disconnect: owner/admin), `connector.sync` (import: owner/admin/manager), `connector.data.read` (all roles) | |

## 8. Status and state machines (`state-machines.ts`)

| Entity | States | Notes |
|---|---|---|
| Store | draft, pending_connection, active, paused, archived | transitions exist; pause/resume/archive have no UI yet (BL-ONB-08) |
| Integration | not_connected, authorization_pending, validating, syncing, connected, attention_required, degraded, reconnecting, disconnected | 9 states (C-12). Producers today: authorization_pending, connected, disconnected (custom); validating ("not tested yet"), connected, attention_required, disconnected (WooCommerce, ADR-CON-7) |
| Operation | queued, in_progress, waiting_external, completed, partially_completed, failed, needs_attention, paused, cancelled | terminal states have no exits |

Truthfulness rules: "Connected" only after a real event; "Live" only after verified publish (native publish verification pending, BL-ONB-09); `StatusBadge` always shows text plus icon; status page polls `/api/app/stores/[storeId]/status` (3 s growing to 30 s, stops when hidden or settled) and shows a "Data as of" timestamp. The status route is tenant-scoped and returns 404 for foreign stores.

## 9. Operations queue and worker

`operations` stores kind, status, `idempotency_key` (unique per tenant), input/progress/result, `attempts`, `max_attempts` (default 5), `run_after`, `locked_until` and a claim index on `(status, run_after)`. Automation runs are jobs of kind `automation.run` (`automation-engine.ts`).

**Worker (`src/server/worker/`).** `runWorkerTick(db, opts)` is ONE bounded pass: claim due runs with `FOR UPDATE SKIP LOCKED` plus a lease token, run them, record `job_runtime_ms` per execution (idempotent ledger key = lease token), reconcile stale-store usage at most every 15 minutes (the cadence slot is one atomic upsert, so concurrent workers reconcile once), and write a heartbeat row (`worker_state`). Bounds per tick: max runs 25 (cap 200), max wall time 20 s (cap 55 s), per-tenant share 5 runs while other tenants have work (idle capacity may be used afterwards), per-run timeout 60 s (a run parks itself with reason `worker_time_budget` and resumes), per-send timeout 15 s (unknown outcome, retried with the same idempotency key). Before every step that does work the worker re-checks its lease and the automation status (paused or deleted stops the run) and the stop rules. Expired leases are reclaimed; a job that keeps crashing is failed after `max_attempts`.

| Entry point | How | Notes |
|---|---|---|
| Cron / hosting scheduler | `POST /api/internal/worker-tick` with `Authorization: Bearer $WORKER_SECRET` | Secret compared in constant time (hash then `timingSafeEqual`); unset or under 16 characters = 503; per-IP and global rate limits; body and query ignored; returns counts only |
| Second process | `npm run worker` (loop, idle poll `WORKER_POLL_MS`, SIGINT/SIGTERM finish the current pass) | Needs `DATABASE_URL` (the embedded PGlite file allows one process; use the route then) |

No timer runs inside the Next server. Any number of callers may run at once; correctness comes from the database (leases, idempotency keys), not from there being only one.

**Quiet hours.** Optional `quietHours {start, end, appliesTo}` in the automation definition, evaluated in the STORE's time zone (Intl, so DST and day boundaries follow the zone). A send step inside the window is not sent: the run stays `queued` with `waiting_reason = quiet_hours` and `next_run_at` set to the window end; consent and stop rules are re-checked when it resumes. A store without a valid time zone is not guessed: the run goes to `needs attention`.

**Messaging.** No live provider exists. `MESSAGE_SENDER` empty = refuse truthfully (`needs attention`); `test_outbox` = write to `test_outbox_messages` (recipient masked, idempotent per key). Run wording is in `src/lib/automation-wording.ts`: "sent to test outbox", never "delivered".

## 10. AI gateway (`src/server/ai/`)

Flow of `AiService.invoke`:

1. Validate input (zod, 100,000 character cap) and authorise (`ai.use`, store belongs to tenant).
2. Redact secrets and card numbers (`dtz_sk_`, `sk-`, `AIza`, Bearer tokens, private keys, Luhn-valid card numbers).
3. Per-tenant in-process concurrency ceiling (4).
4. **Router** picks a provider from config-driven preferences per task: capability, data-sensitivity approval, quality tier, input size, cheapest adequate tier. A circuit breaker (5 failures, 60 s cooldown) with enable/disable kill switch removes unhealthy providers. Fallback only after retryable failures are exhausted; never for permanent or policy errors.
5. **Admit** atomically: `FOR UPDATE` on `ai_tenant_limits`, reserve units against the monthly cap. Overage default is `block` and cannot be set to allow through `setAiLimits`. Per-request cost ceiling; unknown price cannot prove a ceiling.
6. Call provider with timeout (30 s) and bounded retries (default 2, backoff with jitter).
7. **Ledger**: write the `ai_usage` row before returning success. Idempotent by `(tenant_id, request_id)`; replay of the same id is a conflict. Cost is always labelled **estimated**; prices come from the versioned `ai_pricing` table (empty today; `addPricing` requires a verification note; costs round up).
8. **Privacy**: ledger stores counts, model, cost, feature, status. It never stores prompts or outputs.

`getUsageSummary` aggregates by feature and model. Limit changes are audited. Only `FakeProvider` exists: **no real OpenAI, Anthropic or Gemini adapter, no price data, no UI** (BL-AIG-06..08, blocked on D-03). Breaker state and concurrency counters are per process (BL-AIG-09).

## 11. Interface layer

Marketing home, auth pages, merchant app (`/app`: overview, onboarding, stores, store detail, developers). Navigation lists only built modules. Forms use a uniform result type with field errors, preserved input, reference ids for internal errors (no stack traces), duplicate-submit guard and a typed `DISCONNECT` confirmation. Tokens are in `src/app/globals.css` (it points to `docs/DESIGN.md`, which does not exist yet, BL-UX-09). Security headers are set per request in `src/proxy.ts` (builders in `src/lib/security-headers.ts`): nonce-based CSP with no third-party origins and no `unsafe-eval` in production, nosniff, referrer policy, frame deny, permissions policy, HSTS only when `HSTS_ENABLED=true`; `next.config.ts` repeats the static ones for assets. Pages render per request so the nonce can be applied. `/api/health` runs `select 1`; `/api/ready` also checks migrations. Config is validated at start (`src/server/config.ts`, `src/instrumentation.ts`). See [THREAT_MODEL.md](THREAT_MODEL.md) and [RUNBOOK.md](RUNBOOK.md).

## 12. Proposed: deployment and backup (not decided)

Nothing here is approved. Hosting, domain and any paid service need founder approval (D-01, D-12, D-13).

| Topic | Proposal | Why |
|---|---|---|
| Runtime | One Node 22 process running `next start`, one Postgres | Matches the cost directive's low-recurring-cost goal |
| Database | Managed or self-hosted Postgres via `DATABASE_URL`; Supabase works if chosen, nothing in code is Supabase-specific | Avoids lock-in |
| Local / CI | PGlite, no network | Already in place |
| Baseline | Design for the 1 GB RAM / 1 CPU host named in the specs until real hosting is measured (conflict C-05); the build sandbox (about 16 GB, 4 CPUs) is not a sizing reference | Prevents under-sizing |
| Background | Single worker process using the DB-backed runner (BL-PLT-02) before introducing Redis or a queue service | No extra service |
| Backups | Scheduled logical dump to a separate location, retention policy, restore drill recorded (BL-PLT-10) | Restore, not backup, is the requirement |
| Secrets | Server environment or host secret store; never in repo, DB plaintext or logs. External platform credentials are AES-256-GCM encrypted with `INTEGRATION_CREDENTIALS_KEY` (BL-INT-05, ADR-CON-5); master-key rotation is BL-INT-13 | R-PLT-08 |
| Multi-process | Requires shared rate limits (BL-PLT-07) and persisted breaker state (BL-AIG-09) first | Today's limiters are per process |
| Delivery | CI (BL-PLT-12), staging, runbook and rollback (BL-PLT-11) | No CI exists today |

## 13. Cost implications

| Area | Cost effect | Control |
|---|---|---|
| Hosting and DB | Unknown until D-01 | Measure first (BL-PLT-09); start on smallest viable plan |
| AI | Only variable cost in the codebase; per-tenant monthly cap, overage blocked by default, cheapest adequate tier, estimates labelled | Needs verified prices before real providers (BL-AIG-07) |
| Messaging, payments, storage | Not wired | Each needs founder approval and a cost line in the cost register (BL-PLT-20) |
| Events and logs | Table growth | Retention jobs (BL-PLT-15, BL-EVT-07), 32 KB body limit already enforced |
| Scrypt at sign-in | CPU and about 16 MiB per attempt | Throttles run before hashing |

## 14. Known limitations (as of this commit)

| Limitation | Item |
|---|---|
| Rate limiters, AI breaker and concurrency are in memory (one process) | BL-PLT-07, BL-AIG-09 |
| Tests use PGlite only; Postgres driver path and real row locking untested | BL-PLT-16 |
| No CI, backups, structured logging, metrics or admin interface | BL-PLT-04, -10, -12, -18 |
| Events are stored but not processed | BL-EVT-03 |
| Worker has no external caller wired yet (cron/scheduler or `npm run worker` must be set up at deploy); no live messaging provider | BL-AUT-FU, D-01 |
| No email/notification channel, so no verification or reset | BL-ACC-04, -05 |
| Turbopack warns about dynamic path tracing in `factory.ts` (migrations folder join); build still succeeds | informational |
| `playwright.config.ts` says e2e builds first, but `npm run test:e2e` does not | run `npm run build` first |

## 15. Dashboard time rule (BL-ANL-01)

A "day" is a calendar day in the store's time zone (UTC if missing). Today = local midnight until now; 7/30/90 days = today plus the previous N-1 whole local days (newest bucket partial). Windows are half-open instants, so DST days (23/25 h) stay one bucket. Orders are grouped by (local day, currency) in one bounded query; periods derive from those buckets. "Orders" exclude cancelled; "order value" is the order total; money is never summed across currencies. No new indexes: range queries use `orders_store_placed_idx`, best sellers join via `order_items_order_idx`, events use `events_store_received_idx`. The open-payments query scans one store's orders; add a partial index only if measured slow. Usage limits live in `tenant_limits` (platform-set, read-only to merchants, warn only).
