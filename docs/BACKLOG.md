# Backlog

Epics > modules > tasks, traced to requirement IDs in [PRD_CONSOLIDATED.md](PRD_CONSOLIDATED.md). Status reflects the code on 2026-12-13 (verified by reading the repository; `npm run typecheck`, `npm run lint`, `npm test` (53 tests) and `npm run build` passed on this commit; the Playwright suite was **not** re-run for this pass).

## Legend

| Item | Meaning |
|---|---|
| Priority | **P0** release-blocking foundation or safety · **P1** core product · **P2** advanced / after validation (see conflict C-10) |
| Status | `done` implemented and covered by a test · `in progress` being built right now by another agent (catalogue/inventory, automation engine backend, UI quality pass) · `not started` |
| Blocked | `D-xx` = waiting for a founder decision in [DECISIONS.md](DECISIONS.md) |
| Test refs | **U** `tests/unit/core.test.ts` · **F** `tests/integration/foundation.test.ts` · **H** `tests/integration/hardening.test.ts` · **A** `tests/integration/ai.test.ts` · **E** `tests/e2e/merchant-journeys.spec.ts` |

Every new task must also include: tenant-isolation test for new tables, permission test for new actions, truthful-status check, and an e2e step for user-facing journeys (see Definition of Done in [CLAUDE.md](../CLAUDE.md)).

## Epic overview

| Epic | Scope | State today |
|---|---|---|
| EP-FND | Accounts, tenancy, audit, platform operations | Core done; operations, backups, hosting, CI not started |
| EP-ONB | Onboarding and store lifecycle | Both entry paths done; native setup beyond profile not started |
| EP-INT | Integrations, event intake, developer tools | Custom API path done; connectors and event processing not started |
| EP-CAT | Catalogue and inventory | In progress (other agent) |
| EP-TPL | Industry templates and configuration (spec: Multi_Industry_Template_and_Adaptive_Customization_Strategy) | Phase 1 foundation + Apparel pilot built (pending merge); Phases 2-6 not started |
| EP-CHK | Storefront, cart, checkout, payments, orders, tax, shipping | Not started (blocked on D-02, D-05) |
| EP-CUS | Customers, consent, promotions, content | Not started |
| EP-FUL | Fulfilment and returns | Not started |
| EP-AUT | Automation engine and messaging | Engine in progress (other agent); messaging not started |
| EP-ANA | Analytics and buyer intelligence | Not started |
| EP-AI | AI gateway and governance | Gateway done with a fake provider only; no real provider |
| EP-AST | Chat Everything assistant | Built-in engine works end to end; live model adapters built, live Gemini NOT VERIFIED |
| EP-AIF | AI features | Not started (deferred) |
| EP-SUP | Support workspace | Not started (deferred) |
| EP-UX | App shell, status UX, design system | Shell and status done; quality pass in progress |
| EP-WEB | Brand, website, documentation | Homepage and auth pages done |
| EP-BIL | Metering, plans, billing | Not started (AI metering done under EP-AI) |
| EP-QA | Quality, security review, release gates | Test suites done; threat model and pilot checklist not started |
| EP-GOV | Legal, privacy, validation (founder-gated) | Not started |
| EP-ADV | Deferred models and scope | Parked |

---

## EP-FND — Foundation and platform

### ACC — Accounts and sessions

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-ACC-01 | Sign-up creates user, tenant and Owner membership atomically with a session | R-TEN-03 | P0 | — | done | Duplicate email (any case, including concurrent) rejected; field-level errors; password min 10 chars, scrypt-hashed. F, E |
| BL-ACC-02 | Sign-in with generic failure message and no account-existence timing oracle; throttled per IP and per IP+email before hashing | R-TEN-04 | P0 | — | done | Wrong password and unknown email give the same message; one IP cannot lock out another. F, H |
| BL-ACC-03 | Session: random token (only sha256 stored), httpOnly + sameSite=lax cookie (secure in production), 30-day TTL, membership and tenant status re-checked every request, sign-out deletes the row | R-TEN-04 | P0 | — | done | Revoked membership removes tenant context immediately; garbage tokens resolve to null. F |
| BL-ACC-04 | Email verification at sign-up | R-TEN-03 | P1 | D-04 (email provider) | done (outbox + fake provider; real delivery waits on D-04) | Rule (ADR-ACC-3): unverified users keep working (stores, publishing) but cannot invite teammates; honest banner; resend (3 burst, 1 per 2 min, 5 per day); 48 h single-use hashed link; confirm needs a button press (scanners cannot consume it). Integration + e2e |
| BL-ACC-05 | Password reset and change; revoke other sessions on change | R-TEN-04 | P1 | BL-ACC-04 | reset done; in-app password change not started | Reset: same answer for known/unknown address, rate limited, 1 h single-use hashed link, all sessions of the user deleted, audit, "password changed" notice queued. Integration + e2e |
| BL-ACC-06 | Optional MFA (TOTP) for owner/admin | R-TEN-04 | P2 | BL-ACC-04 | not started | Enrolment, recovery codes, enforcement option per tenant. Integration + e2e |
| BL-ACC-07 | Session list and revoke-all; absolute/idle timeout review | R-TEN-04 | P2 | — | not started | User can see and end sessions. Integration |
| BL-ACC-08 | Transactional email outbox: queued/sent/failed/needs_attention, idempotency keys, validated plain-text templates, provider interface with fake provider only (refused in production unless `ALLOW_FAKE_EMAIL=true`), bounded drain (batch, timeout, 5 attempts, backoff, expiry), worker-tick step, developer inbox `/api/dev/mail/latest` (off in production) | R-TEN-03 | P1 | D-04 for a real provider | done | Secret links removed from the row once final; logs carry ids only. Real provider = new class behind `EmailProvider`. Integration + unit |
| BL-ACC-09 | Email outbox housekeeping: retention/pruning of old rows and dev previews; delivery webhooks (bounce/complaint) | R-TEN-03 | P2 | D-04, D-08 | not started | Needs the provider and retention decision |
| BL-TEN-10 | Staff-seat limit on invitations from the plan | R-TEN-06 | P2 | D-07 | not started | Today a fixed cap of 50 members + open invitations per workspace (bounded work); plan limits are not exposed by the usage module |

### TEN — Tenancy, roles, team

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-TEN-01 | Tenant and store model with composite foreign keys; tenant-scoped service layer; foreign ids behave as not found | R-TEN-01, R-TEN-02 | P0 | — | done | Tenant B cannot list, read, mutate or see events of tenant A; malformed ids = not found; an API key writes only into its own store. F, E |
| BL-TEN-02 | RBAC matrix: roles owner, admin, manager, staff, analyst × 13 actions, enforced in services | R-TEN-05 | P0 | — | done | Staff cannot create stores or manage integrations; matrix covered by unit test. U, F |
| BL-TEN-03 | Team invitations and member management (invite, accept, expire, revoke, change role) | R-TEN-06 | P1 | BL-ACC-04, D-04 | done (email delivery waits on D-04; staff-seat limit waits on D-07) | Membership is not implied until accepted; revoked access takes effect on next request; audited. Page `/app/team`, `/invite/<token>`. Integration + e2e |
| BL-TEN-04 | Store-scoped membership (e.g. Manager limited to assigned stores); schema has no store scope today | R-TEN-05, R-TEN-06 | P1 | BL-TEN-03 | not started | Manager cannot read or change unassigned stores through UI or API. Isolation test |
| BL-TEN-05 | Optional Postgres row-level security as defence in depth (if host supports it) | R-TEN-01 | P2 | D-01 | not started | Direct SQL as a tenant role cannot read another tenant. Integration against real Postgres |
| BL-TEN-06 | Automated schema check: every tenant-owned table has `tenant_id` and store-owned tables use the composite FK | R-TEN-01 | P1 | — | not started | Test fails when a new table lacks the pattern. U |
| BL-TEN-07 | Workspace switcher for users who belong to several tenants (session stores one active tenant) | R-TEN-08 | P2 | — | done (switcher in the side menu; a tab left on the earlier workspace is stopped) | Switch verifies active membership; context shown in top bar. E |
| BL-TEN-08 | Honour suspended/closed tenants at session resolution and event intake | R-TEN-11 | P0 | — | done | Events refused for suspended tenant; session has no tenant context. H |
| BL-TEN-09 | Tenant lifecycle tooling (suspend, close, reactivate) | R-TEN-10 | P2 | BL-PLT-18 | not started | Audited operator action; merchant sees plain-language state. Integration |
| BL-TEN-10 | Account closure, data export and deletion workflow with disclosed legal-retention exceptions | R-TEN-11 | P1 | D-08 | not started | Export delivered; deletion verified; audit retained per policy. Integration |

### AUD — Audit

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-AUD-01 | Audit rows written for tenant created, store created/published, integration created/connected/disconnected/reconnect started, API key rotated, AI limits changed (sensitive flag, trace id, safe summary only) | R-TEN-07 | P0 | — | done | Entries never contain secrets. F (store.created asserted; others written but only partly asserted) |
| BL-AUD-02 | Audit log viewer (`/app/settings/activity`): tenant-wide, filters (store, person, action prefix, UTC dates), cursor paging 50 rows, plain-language sentences from an allow-list of summary keys, raw action name for unknown actions | R-TEN-07 | P1 | — | done | `audit.read` owner/admin only; cross-tenant, cursor, secrets-never-shown tests (`tests/integration/audit-log.test.ts`, `tests/unit/reports-core.test.ts`); e2e `reports.spec.ts` |
| BL-AUD-03 | Extend coverage: member/role changes, sign-in events, exports, deletions, support access | R-TEN-07 | P1 | BL-TEN-03 | not started | Each listed action produces an audit row. Integration |
| BL-AUD-04 | Retention and tamper-evidence policy for audit data | R-TEN-11 | P2 | D-08 | not started | Documented retention; purge job respects policy |

### PLT — Platform operations and cost control

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-PLT-01 | `operations` table (persisted jobs) and legal state machine (queued, in progress, waiting external, completed, partial, failed, needs attention, paused, cancelled) | R-AUT-10, R-UX-03 | P0 | — | done | Terminal states have no exits; impossible transitions rejected. U |
| BL-PLT-02 | Database-backed job runner: claim with `run_after`/`locked_until`, bounded concurrency, exponential backoff, max attempts, stuck-job recovery, dead-letter visibility, per-tenant fairness | R-AUT-10, R-EVT-04, R-PLT-02 | P0 | BL-PLT-01 | done (automation jobs) | Two runners never process one job twice; crash recovers; retries bounded. Integration (concurrency + crash). Done: `runWorkerTick`, SKIP LOCKED claim + lease token, per-tenant tick share, tick/run/send time bounds, route + `npm run worker`, tests on PGlite and real Postgres 16. Open: dead-letter screen (BL-PLT-03), shared rate limit across processes (BL-PLT-07), other job kinds |
| BL-PLT-03 | Operations read API and background task centre (persisted job id, real progress only, survives refresh) | R-UX-05 | P1 | BL-PLT-02 | not started | Tenant-scoped; no invented percentages. Isolation + e2e |
| BL-PLT-04 | Structured logging with trace ids, secret/PII redaction, log rotation; replace ad-hoc `console.error` | R-PLT-02, R-PLT-04 | P1 | D-01 | in progress | No secrets in logs (test with seeded secret); rotation configured Done: JSON logger with redaction and request ids (`src/server/logging.ts`, tests OPS), used in event intake and server-action failures. Remaining: replace other `console.error` calls, rotation is host-side (documented in RUNBOOK). |
| BL-PLT-05 | Resource and capacity metrics (CPU, RAM, disk, DB size, queue depth/oldest job, failure rate) and monthly cost report | R-PLT-04 | P1 | BL-PLT-02, D-01 | not started | Operator view; thresholds documented |
| BL-PLT-06 | Health endpoint `/api/health` (liveness + DB reachability, no internals) | R-PLT-04 | P0 | — | done | 200 ok / 503 degraded. Used as the e2e readiness check Also `/api/ready` (DB reachable within 2 s and all migrations applied; counts only). |
| BL-PLT-07 | DB-backed (shared) rate limiting replacing the in-process token buckets, needed before running more than one process (noted in `rate-limit.ts`) | R-PLT-03 | P1 | D-01 | done | Limits hold across two processes; bounded storage. Integration `RATE_LIMIT_STORE=database` uses Postgres `rate_limit_buckets` (`rate-limit-db.ts`); memory stays default. Tests: concurrent callers, fallback, real Postgres (opt-in). **NOT VERIFIED:** two real app processes under load. |
| BL-PLT-21 | Tenant usage counters: idempotent ledger, exact/estimated/reconciled labels, event-intake counter, catalogue recount | cost plan §5 | P1 | BL-PLT-01 | done | Replay never double-counts; cross-tenant refused; unmeasured is not zero. Integration (`usage.test.ts`). Remaining: scheduler for `reconcileStaleStores`, media/bandwidth/order metrics, merchant and platform-admin screens, limits (Phases 3-5) |
| BL-PLT-06 | Health endpoint `/api/health` (liveness + DB reachability, no internals) | R-PLT-04 | P0 | — | done | 200 ok / 503 degraded. Used as the e2e readiness check |
| BL-PLT-21 | Tenant usage counters: idempotent ledger, exact/estimated/reconciled labels, event-intake counter, catalogue recount | cost plan §5 | P1 | BL-PLT-01 | done | Replay never double-counts; cross-tenant refused; unmeasured is not zero. Integration (`usage.test.ts`). Scheduler for `reconcileStaleStores` and `job_runtime_ms` metering now run from the worker tick. Remaining: media/bandwidth/order metrics, merchant and platform-admin screens, limits (Phases 3-5) |
| BL-PLT-22 | Platform super-admin portal v1 (read-only): separate staff identity, `/platform` login, overview, organizations list and detail, platform audit trail | founder request | P1 | BL-PLT-21 | done (v1) | Staff are not tenant users; merchant cookie never opens it and the reverse; 404 unless `PLATFORM_ADMIN_ENABLED=true`; no default account (CLI `scripts/create-platform-admin.ts`); hardened sign-in (IP + email limits, generic error, audit); counts only, no buyer data (tested). Tests: `platform-core`, `platform` (integration), e2e `platform.spec.ts`. **NOT VERIFIED:** real Postgres run of the list queries; two processes. Two-step sign-in now in place (BL-PLT-23) |
| BL-PLT-23 | TOTP two-step sign-in for platform admins (required before real use) | BL-PLT-22 | P0 | BL-PLT-22 | done | RFC 6238 (SHA-1, 6 digits, 30 s, ±1 step) on node:crypto, no new dependency. Password step only issues a single-use challenge (sha256 in `platform_admin_challenges`, 5 min to verify, 15 min to enrol, pending cookie); session only after a valid code or recovery code. First sign-in must enrol: key shown as text + `otpauth://` link (no QR: would need a dependency or a hand-written encoder) until confirmed, then never again; 10 one-time recovery codes (80-bit, sha256 only) shown once, session after "I saved them". Secret encrypted AES-256-GCM with `PLATFORM_TOTP_KEY` (admin id as AAD); production refuses the portal without the key; `PLATFORM_ADMIN_ALLOW_NO_2FA` is obsolete (ignored). Replay guard (step must be newer than the last accepted, atomic), 5 wrong codes end the challenge, second step uses the platform limiters (per IP and per admin), audit `platform.login.password_accepted`, `platform.2fa.failed` (reason name only), `.recovery_code_used`, `.enrolled`, `.reset`, `.rate_limited`. Sessions are refused for admins without 2FA. Reset only via `scripts/reset-platform-admin-2fa.ts` (no UI). Tests: `unit/platform-totp`, `integration/platform-2fa`, e2e `platform.spec.ts` (enrol, replay refused, fresh code, recovery code once; desktop + mobile). **Deviations:** no 15-minute account lockout (challenge cap + limiters instead, so an attacker cannot lock staff out without the password); no owner reset in the UI (CLI only, by design). **Open:** key rotation tool; an attacker who already has a not-yet-enrolled admin's password can enrol first (enrol right after creating the account); QR code; NOT VERIFIED on real Postgres and with a real phone app |
| BL-PLT-24 | Suspend / unsuspend a tenant with a reason and audit (platform owner only) | BL-TEN-09, BL-PLT-22 | P2 | BL-PLT-22, BL-PLT-23 | Planned | Needs a founder decision on policy. `platform.tenant.suspend` action owner-only; reason 10-500 chars required; sets `tenants.status` through the state machine; writes `platform_audit_logs` and a tenant audit row; merchant sees a plain-language notice at sign-in and cannot place changes; storefront stops taking orders. Integration (permission, reason, merchant effect) + e2e. Impersonation stays out of scope
| BL-PLT-25 | Platform portal review/hunt fixes: junk-email flood can no longer flush a real admin's lockout (only real staff emails get their own bucket), global sign-in backstop, NUL/lone-surrogate search, overview shows 'unreachable' instead of crashing, proxy gate decodes path variants, production refuses the portal without `PLATFORM_ADMIN_ALLOW_NO_2FA=true` (superseded by BL-PLT-23: now needs `PLATFORM_TOTP_KEY`), admin script names the bad field | BL-PLT-22 | P1 | BL-PLT-22 | Done | `tests/integration/platform-fixes.test.ts`. Open (Low, logged): X-Forwarded-For is trusted until the proxy is known; overview/list reads are not audited (only tenant detail is); old platform session survives re-login until its 8 h expiry; a lockout of a real admin by an attacker is still possible (ADR-PLT-1); RATE_LIMIT_STORE=database is required when the portal is on; BL-PLT-06/07/21 duplicate rows above |
| BL-ORD-M6A | Orders backend: quote, idempotent placeOrder, COD + fake online payment adapter, oversell-safe stock, cancel/restock, order state machines, merchant order functions, buyer lookup with proof | R-ORD, R-CHK | P0 | BL-CAT | done (backend only) | 74 integration tests incl. oversell race; real-Postgres race test passed once locally. Remaining: public routes with rate limiting, cart/checkout UI, merchant orders screens, real payment provider (D-02), returns, shipping zones, coupons, abandoned-order stock release |
| BL-AUT-FU | Automation/catalogue review follow-ups. **Done (worker slice):** lease check before every step, send timeout, events index `(tenant, store, event_name, occurred_at)` for stop rechecks, bounded keyset scan of pending runs per event, atomic `cancelRun`, 50 automations per store cap, scheduler (`runWorkerTick`) and quiet hours in the store timezone. **Still open:** skip per-event scan when a store has no stop rules (index-backed today); compare stop events by received time (clock skew); composite FKs on run/task tables; consent_records append-only trigger; unarchive variant and SKU reuse; variant cap and batched stock movements; stale-run cutoff on re-activate; policy for replayed old events; reject `__proto__` keys; strip bidi override characters in names; `hasSellableProduct` should require an active variant | review + bug hunt 2026-12 | P1 | BL-PLT-02 | in progress | Remaining items are logged, not fixed: none is a security or data-loss defect today |
| BL-ORD-M6B | Cart, checkout and order screens: browser cart (variant id + qty only), server-priced cart/checkout/confirmation pages, rate-limited public actions, merchant orders list/detail/actions, checkout settings, truthful publish checklist (payments, shipping/tax review, policies), e2e that publishes a store and places a COD order | R-ORD, R-CHK, R-ONB-03 | P0 | BL-ORD-M6A | done | Integration (checkout-ui), unit and e2e (checkout.spec, desktop + mobile). Remaining: real payment provider (D-02), emails/WhatsApp confirmations, couriers, GST invoices, returns, coupons, saved carts across devices, order-status polling |
| BL-ORD-SEC1 | Order link token (A4/D-03) and unpaid-order stock expiry: random 192-bit token in `/s/<slug>/order/<token>`, hash only, one not_found for every miss, rate limited; number + email fallback limited to status and totals. Worker pass cancels online orders still awaiting payment after the window (env `ORDER_PAYMENT_EXPIRY_MINUTES`, default 30; per-store setting), releases stock once (ledger idempotency key); a late payment is recorded as paid, flagged "needs attention", order stays cancelled | A4, D-03, R-ORD | P0 | BL-ORD-M6B | done | Integration (`order-token-expiry.test.ts`, `checkout-ui.test.ts`) and e2e (`checkout.spec.ts`, desktop + mobile). Migration 0019 (lead renumbers on merge). Real payment provider still open (D-02) |
| BL-AUT-FU | Automation/catalogue review follow-ups: lease check and send timeout before each send; events index for stop-rule rechecks; skip per-event scan when no stop rules; compare stop events by received time (clock skew); cap automations per store; atomic cancelRun; composite FKs on run/task tables; consent_records append-only trigger; unarchive variant and SKU reuse; variant cap and batched stock movements; stale-run cutoff on re-activate; scheduler that calls `processDueRuns` and quiet-hours rules; policy for replayed old events; reject `__proto__` keys; strip bidi override characters in names; `hasSellableProduct` should require an active variant | review + bug hunt 2026-12 | P1 | BL-PLT-02 | not started | Logged, not fixed: none is a security or data-loss defect today; automations never run until a scheduler exists |
| BL-PLT-08 | Per-tenant quotas and concurrency caps (events/day, jobs, storage, API calls) with warnings before limits | R-PLT-03, R-BIL-01 | P1 | BL-BIL-01 | not started | One tenant's flood cannot starve another. Load test |
| BL-PLT-09 | Verify real hosting environment and measure baseline (RAM, CPU, disk, DB size, p95 latency); load test at MVP volumes | R-PLT-09 | P0 | D-01 | not started | Measured numbers recorded in ARCHITECTURE.md; sizing justified |
| BL-PLT-10 | Backups to a separate location, restore test, documented schedule, RPO and RTO | R-PLT-05 | P0 | D-01 | in progress | A restore into a clean database is demonstrated and recorded Done: `scripts/backup.sh`, `scripts/restore-verify.sh`, retention, restore proven on a throwaway PostgreSQL 16 (see RUNBOOK). Remaining: off-site location, schedule, RPO/RTO agreed (D-01). |
| BL-PLT-11 | Deployment runbook, environment guide, rollback plan, staging approach | R-PLT-05, R-PLT-06 | P0 | D-01 | in progress | Repeatable deploy by someone other than the author `docs/RUNBOOK.md` written (start/stop, env, backup, incidents, rotation). Deploy and rollback steps wait for hosting. |
| BL-PLT-12 | CI pipeline running typecheck, lint, test, build and e2e (proposal only) | R-PLT-08 | P1 | — | in progress | Failing check blocks merge `ops/ci.yml.proposed` defines typecheck, lint, test, build (no e2e). Not active; uses GitHub Actions minutes once activated. Required-check setting is manual. |
| BL-PLT-13 | Baseline secure headers (nosniff, referrer policy, frame deny, permissions policy) | R-PLT-08 | P0 | — | done | Set in `next.config.ts` |
| BL-PLT-14 | Content-Security-Policy, HSTS (when HTTPS host known), dependency vulnerability scan, secret scan | R-PLT-08 | P1 | D-01 | in progress | CSP without unsafe-inline where feasible; scan in CI Done: nonce CSP without unsafe-eval/unsafe-inline scripts, HSTS behind `HSTS_ENABLED`, startup config validation. Remaining: dependency scan, secret scan, HTTPS e2e for HSTS. |
| BL-PLT-15 | Data retention jobs (events, failed payloads, logs, temp files, uploads) with documented limits | R-PLT-02, R-TEN-11 | P1 | BL-PLT-02, D-08 | not started | Table growth bounded; policy documented |
| BL-PLT-16 | Run the whole test suite against a real Postgres (`DATABASE_URL`, postgres-js path); today tests use PGlite only | R-PLT-01 | P1 | D-01 | done: 1428 passed on PostgreSQL 16 (local server) | Same 53 tests green on real Postgres incl. row-lock and concurrency cases |
| BL-PLT-17 | Migration review checklist and rollback procedure (forward-only SQL today) | R-PLT-05 | P1 | — | not started | Each migration has a documented rollback or restore point |
| BL-PLT-18 | Platform Super Admin interface (separate layout and auth boundary): tenant directory, plans, integration/queue health, audited support access | R-TEN-10 | P2 | BL-PLT-02, BL-AUD-02 | not started | Not reachable from merchant navigation; every action audited |
| BL-PLT-19 | Feature flags and plan entitlements mechanism | R-AUT-09, R-BIL-02 | P2 | BL-BIL-02 | not started | Disabled features are hidden and server-refused |
| BL-PLT-20 | Mapping of every feature to infrastructure and provider cost (cost register) | R-PLT-04, R-PLT-07 | P1 | D-01 | not started | Fixed vs variable vs per-tenant costs listed and reviewed monthly |

---

## EP-ONB — Onboarding and store lifecycle

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-ONB-01 | Onboarding choice screen with two equally weighted paths | R-ONB-01 | P0 | — | done | Both visible and working. E |
| BL-ONB-02 | Create native store as Draft: name, country, currency, time zone validated against platform data; audited | R-ONB-02 | P0 | — | done | Invalid country/currency/time zone give field errors; staff role refused. F, E |
| BL-ONB-03 | Publish guard and setup checklist; steps for unbuilt modules show "unavailable", never complete; publish disabled while blockers remain | R-ONB-03 | P0 | — | done | Cannot publish with mandatory setup incomplete. F, E |
| BL-ONB-04 | Connect-store form with honest platform availability (Custom website and WooCommerce available; Shopify "not available yet") | R-ONB-04 | P0 | — | done | https required (http only for localhost in dev). WooCommerce form: name, address, consumer key/secret, saved then tested. F, E |
| BL-ONB-05 | Stepper with save-and-resume, required/optional labels and progress summary | R-ONB-06 | P1 | BL-CAT-01 | not started | Leave and return resumes at the right step. E |
| BL-ONB-06 | Brand, logo, theme, navigation and starter pages for native store | R-ONB-02 | P1 | BL-CMS-01 | done | Preview equals live data. E |
| BL-ONB-07 | Store settings page (edit profile, language, contact, domain) with unsaved-change warning | R-ONB-02 | P1 | — | partial: settings built, unsaved-change warning not | Saves show timestamp; failures keep input. E |
| BL-ONB-08 | Pause, resume, archive store actions with confirmation (transitions exist in `storeTransitions`, no actions) | R-ONB-07 | P1 | BL-AUD-01 | not started | Role-checked, audited; events refused for paused/archived (already enforced at intake). Integration |
| BL-ONB-09 | Native publish verification (preview, draft versions, live check before showing "live") | R-ONB-02, R-ONB-03 | P1 | BL-STF-01, BL-CMS-01 | done | "Live" shown only after verified publication. E |
| BL-ONB-10 | Plan-based limit on number of stores | R-ONB-01 | P2 | BL-BIL-02 | not started | Limit enforced server-side with clear message |
| BL-ONB-11 | Guided activation after publish/connect (test checkout, first workflow) without fake data | R-ONB-02 | P2 | BL-AUT-07 | not started | Steps reflect real state |

---

## EP-INT — Integrations, events, developer tools

### INT — Integration hub

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-INT-01 | Custom website integration: store (connected/custom), public site id, server API key (only sha256 stored, shown once), first valid event moves integration to Connected and store to Active | R-INT-04, R-INT-06 | P0 | — | done | Credentials issued once; waiting state shown until first event. F, E |
| BL-INT-02 | Key rotation (exactly one active key, row-locked), disconnect (revokes keys, refuses events), reconnect (new key, waits for next event) | R-INT-06, R-INT-08 | P0 | BL-INT-01 | done | Old key stops working; a pre-disconnect key cannot finish a new handshake; concurrent rotations leave one key. F, H |
| BL-INT-03 | Integration state machine (9 states) with legal transitions enforced server-side and status metadata for UI | R-UX-03, R-INT-07 | P0 | — | done | Impossible transitions rejected. U. Note: only authorization_pending, connected, disconnected have producers today; the others await connectors |
| BL-INT-04 | Health model: separate connection / sync / capability health, degraded and action-required detection, capability matrix per platform, last sync and last event | R-INT-07 | P1 | BL-INT-06 | not started | Never green Connected when auth expired or webhook missing. Integration + e2e |
| BL-INT-05 | Encrypted storage for external platform credentials (envelope encryption, rotation); required before any external connector | R-INT-06 | P0 | D-01 | done (single master key) | AES-256-GCM, AAD-bound to tenant/store/kind, write-only UI (last 4 shown), rotate and delete, fail-closed in production (ADR-CON-5). U (tamper, wrong key, wrong owner), I (no plaintext in DB/audit). Master-key rotation: BL-INT-13 |
| BL-INT-06 | WooCommerce plugin: secure connect/revoke, scoped REST access, signed webhooks, plugin-side cart/checkout capture | R-INT-02 | P1 | BL-INT-05, BL-EVT-05 | partial | DONE without a plugin: connect with read-only REST keys, connection test, signed webhooks (HMAC, idempotent, size cap), disconnect (ADR-CON-2, -6, -7). NOT DONE: WordPress plugin, cart/checkout capture (abandoned cart), OAuth-style key handoff. Manual test against a real WooCommerce store: NOT VERIFIED |
| BL-INT-07 | WooCommerce initial sync, webhook-driven incremental sync, reconciliation job, external-ID mapping | R-INT-02, R-INT-09, R-INT-10 | P1 | BL-INT-06, BL-PLT-02, BL-CAT-01 | partial | DONE: resumable bounded import job (categories, products, variations, 30-day orders) in `operations`, idempotent upserts by external id into read-only mirror (ADR-CON-1, -3), webhook incremental updates, worker tick step, partial/needs-attention/failed states. NOT DONE: scheduled reconciliation that detects missed webhooks, incremental re-import by modified date |
| BL-INT-08 | Shopify app/OAuth connector after validating current scopes, review and distribution rules | R-INT-03 | P2 | BL-INT-07, D-09 | not started | Minimum scopes; rate limits respected |
| BL-INT-09 | Data retention choices on disconnect (retain, export, delete) and what happens to stored events; today data is simply retained (comment in `integrations.ts`) | R-INT-08, R-TEN-11 | P1 | D-08 | not started | Merchant sees consequences before confirming; choice enforced and audited. Integration + e2e |
| BL-INT-10 | "Revocation pending/unknown" state and external revocation handling | R-INT-08 | P1 | BL-INT-06 | not started | Never claims disconnected until revocation verified |
| BL-INT-11 | Integration logs and sync history (start/end, records processed, failures, retry) | R-INT-07, R-INT-11 | P1 | BL-INT-07 | not started | Only real counts; tenant-scoped |
| BL-INT-13 | Master-key rotation for connector credentials (second key id, re-encrypt job) and a merchant "delete imported data" action | R-INT-06, R-INT-08 | P1 | BL-INT-05, D-08 | not started | Old key id still decrypts during rotation; re-encrypt is resumable; delete is audited |
| BL-INT-12 | Connector contract versioning, deprecation policy, adapter contract tests | R-INT-12 | P2 | BL-INT-07 | not started | Breaking API change is caught in CI |

### EVT — Event intake and processing

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-EVT-01 | `POST /api/v1/events`: bearer key, JSON content type, 32 KB limit (streamed read), strict envelope, 12 allow-listed names, schema_version 1, timestamp window (5 min future, 30 days past), NUL/Unicode guard, per-store dedupe, per-IP, per-key and auth-failure rate limits, trace id; tenant/store only from key | R-EVT-01, R-EVT-02, R-EVT-03 | P0 | BL-INT-01 | done | 202 accepted, 200 duplicate, 400/401/403/413/415/429 as documented; concurrent duplicates store one row; body-supplied store ids rejected; old replay still idempotent. F, H, E |
| BL-EVT-02 | Event log in the store page (last 25, no payloads, status, trace id; hidden for roles without `events.read`) | R-EVT-06 | P0 | BL-EVT-01 | done | Tenant-scoped. F, E |
| BL-EVT-03 | Processing pipeline: move events from `received` to `processed`/`failed`, hand off to automation, retries with backoff, dead-letter state. Today every event stays `received` | R-EVT-04, R-EVT-07 | P0 | BL-PLT-02, BL-AUT-02 | not started | Replays and out-of-order events do not duplicate side effects; failures visible. Integration |
| BL-EVT-04 | Typed payload schemas per event (order totals, currency, line items, consent flags) and extended journey events; versioning and deprecation policy | R-EVT-02 | P1 | — | not started | Invalid payloads rejected with field issues; docs generated. Unit + integration |
| BL-EVT-05 | Inbound webhook verification framework (HMAC, timestamp tolerance, replay cache) for platform, payment and carrier webhooks | R-EVT-05 | P0 | — | not started | Bad signature, stale timestamp and replay rejected. Unit + integration |
| BL-EVT-06 | Permissioned, audited replay and reconciliation tools | R-INT-09 | P2 | BL-EVT-03 | not started | Replay is idempotent and logged |
| BL-EVT-07 | Event retention/archival and index review to bound table growth | R-PLT-02 | P1 | BL-PLT-15 | not started | Documented limits; query plans checked |
| BL-EVT-08 | Payload scrubbing: reject or mask card-like numbers and obvious secrets in `data`/`subject` | R-PLT-08 | P1 | — | not started | Test events with card numbers are rejected or masked |

### DEV — Developer Center

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-DEV-01 | Developer Center page: sample request, response codes, rules (reads event names and limit from code) | R-INT-11 | P0 | BL-EVT-01 | done | Matches API behaviour. E (navigation) |
| BL-DEV-02 | Test-event console (send `test_event`, show result and trace) | R-INT-11 | P1 | BL-EVT-01 | not started | Permission-gated; secrets never displayed |
| BL-DEV-03 | Browser JS SDK (public site id, consent-aware, never authoritative for orders/payments) | R-INT-05 | P2 | BL-EVT-04, BL-CUS-02 | not started | Respects consent; no secret in bundle |
| BL-DEV-04 | Outbound signed webhooks with retry and delivery log | R-INT-05 | P2 | BL-PLT-02 | not started | HMAC + timestamp; replay protected |
| BL-DEV-05 | API reference and event schema docs, error catalogue | R-WEB-06 | P1 | BL-EVT-04 | not started | Examples run against a test store |
| BL-DEV-06 | Multiple labelled/scoped API keys per integration (one active key today; `last_used_at` is recorded) | R-INT-06 | P2 | BL-INT-02 | not started | Scoped keys, per-key revocation |

---

## EP-CAT — Catalogue and inventory (in progress by another agent)

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-CAT-01 | Product and variant model in `schema-catalogue.ts`, tenant/store scoped, SKU/barcode uniqueness, services with permissions | R-CAT-01, R-CAT-02 | P0 | — | in progress | Composite FKs; cross-tenant test; AI fields stay draft. Integration |
| BL-CAT-02 | Product lifecycle (draft, pending review, active, archived), product history | R-CAT-02 | P0 | BL-CAT-01 | in progress | Illegal transitions rejected; history recorded |
| BL-CAT-03 | Categories, collections, brands, attributes | R-CAT-01 | P1 | BL-CAT-01 | in progress | Tenant-scoped; no orphan references |
| BL-CAT-04 | Product and catalogue UI (list with search/filter/pagination, create/edit, empty/loading/error states) | R-CAT-01, R-UX-12 | P0 | BL-CAT-01 | in progress | Real data only; mobile layout. E |
| BL-CAT-05 | Wire the "Add products" setup checklist item to real catalogue state (currently "unavailable") | R-ONB-03 | P0 | BL-CAT-01 | done | Checklist turns complete only with a valid product |
| BL-CAT-06 | Product media upload with type/size limits, resizing and cleanup; storage choice | R-CAT-01 | P1 | D-01 | done | No duplicate copies; abandoned temp files removed |
| BL-CAT-07 | CSV import/export with mappings, validation report and persisted job status | R-CAT-03 | P1 | BL-PLT-02, BL-CAT-01 | not started | Partial success shows failed rows; large files streamed. Integration |
| BL-CAT-08 | SEO fields and machine-readable product/policy feed | R-CAT-04 | P2 | BL-CAT-01 | not started | Feed matches catalogue; freshness shown |
| BL-INV-01 | Stock model per store/location (on-hand, reserved, committed, available, damaged) | R-INV-01 | P0 | BL-CAT-01 | in progress | Available never negative unless policy allows |
| BL-INV-02 | Adjustments, movement log, low-stock threshold | R-INV-01 | P1 | BL-INV-01 | in progress | Every change has actor and reason; audited |
| BL-INV-03 | Reserve/release for checkout and oversell policy | R-INV-01 | P0 | BL-INV-01, BL-CRT-02 | done | Concurrent checkouts cannot oversell. Concurrency test |
| BL-INV-04 | Reconcile stock from connected stores | R-INV-01, R-INT-10 | P1 | BL-INT-07 | not started | Differences listed, not silently overwritten |

## EP-TPL — Industry templates and configuration

Spec phases: 1 foundation, 2 workflow primitives, 3 pilot, 4 first 5 templates, 5 expand to 25, 6 adaptive onboarding. Test refs: **TU** `tests/unit/templates.test.ts` · **TI** `tests/integration/templates.test.ts` · **TE** `tests/e2e/template.spec.ts`.

| ID | Task | Spec | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-TPL-01 | Capability registry (code-defined, typed, layer/dependencies/status) and per-store `store_capabilities` | §7 phase 1 | P0 | — | done | Only built features are `available`; planned never shown as working; dependency and registry self-check. TU, TI (cross-tenant + composite FK) |
| BL-TPL-02 | Template pack format (zod, versioned, pure data) and inheritance resolver base > archetype > industry | §2, §7 | P0 | BL-TPL-01 | done | Rejects cycles, unknown refs, wrong layering, unknown capabilities, unmet dependencies, money fields; deterministic merge. TU |
| BL-TPL-03 | Immutable `store_config_versions`: preview (no writes), additive apply, explicit override, rollback as a new version, stale-preview guard, audit | §7 versioning | P0 | BL-TPL-02 | done | Merchant edits never overwritten silently; rollback keeps used/renamed categories and edited settings. TI |
| BL-TPL-04 | Provisioning hook records configuration version 1 (Base) for native stores | §12 phase 1 | P0 | BL-TPL-03 | done | Idempotent; stores that predate it get v1 on first apply. TI |
| BL-TPL-05 | Permission `template.manage` (owner/admin/manager) | §10 | P0 | — | done | TU, TI role checks |
| BL-TPL-06 | Merchant screen `/app/stores/[storeId]/template`: capabilities (available vs planned), preview diff, apply, history, rollback | §7 | P0 | BL-TPL-03 | done | Mobile and desktop layout, loading state, errors. TE. Mobile/desktop screenshots taken; see report |
| BL-TPL-07 | Apparel & Fashion pilot pack (size x colour axes, fabric/care/fit, categories, India suggestion, planned apparel capabilities) as data | §3 row 3 | P0 | BL-TPL-02 | done (data + definitions only) | Definitions are recorded, not yet used by product/variant forms (needs BL-TPL-08). TU, TI, TE |
| BL-TPL-08 | Phase 2 primitives so definitions become real: product attribute fields, option-axis-driven variant creation (size x colour matrix), low stock by size | §12 phase 2 | P1 | BL-TPL-07, BL-CAT | not started | Flip `product_attribute_definitions`, `option_axis_definitions`, `size_colour_matrix` to available only when tested |
| BL-TPL-09 | Apparel workflows: exchange-first returns, back-in-stock alerts, pre-orders, collection drops, sell-through analytics | §3, §6 | P1 | BL-FUL, BL-AUT messaging | not started | Each remains `planned` in the registry until built |
| BL-TPL-10 | Merchant capability toggles and custom overrides (L4) with `source = merchant` | §2 L4 | P1 | BL-TPL-03 | not started | Planner already keeps merchant-sourced rows |
| BL-TPL-11 | Next templates as data packs; measure setup time and missing capabilities | §12 phase 4-5 | P2 | BL-TPL-08 | not started | Founder picks the order (see report) |
| BL-TPL-12 | AI configuration assistant: AI output converted to a pack-shaped proposal, validated by the resolver, previewed and approved like any pack | §9, §12 phase 6 | P2 | BL-AIG-06, D-03 | not started | Extension point documented in `template-pack.ts`; no AI provider is called today |

---

## EP-CHK — Storefront, checkout, payments, orders

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-STF-01 | Public native storefront (product list/detail, mobile-first), resolved by store slug/domain | R-ONB-02, R-CRT-01 | P0 | BL-CAT-04 | done | Respects visibility; preview equals live. E (mobile) |
| BL-STF-02 | Domain/subdomain mapping and DNS verification | R-ONB-02 | P1 | D-01 | partial: ownership check built; going live needs D-01, D-12 | Founder approval before any DNS change |
| BL-CRT-01 | Cart model with price snapshots, guest and signed-in carts | R-CRT-01 | P0 | BL-CAT-01 | done | Server validates visibility, price, stock, limits |
| BL-CRT-02 | Checkout: address, shipping, tax, order review, server-side totals, idempotent submit, full payable amount | R-CRT-01, R-CRT-02 | P0 | BL-CRT-01, BL-TAX-01, BL-SHP-01 | done | Client cannot tamper totals; duplicate submit yields one order |
| BL-PAY-01 | Payment provider adapter interface and attempt model with idempotency key | R-PAY-01 | P0 | D-02 | not started | No raw card data stored; fake provider for tests |
| BL-PAY-02 | Verified payment callbacks and reconciliation; order paid only on trusted confirmation | R-PAY-01 | P0 | BL-PAY-01, BL-EVT-05 | not started | Forged callback rejected; replay idempotent |
| BL-PAY-03 | Refunds with approval gate and provider-confirmed state | R-PAY-01, R-AIG-10 | P1 | BL-PAY-02 | not started | States requested/approved/processing/confirmed; permission-checked; audited |
| BL-PAY-04 | Merchant-configurable payment methods (e.g. COD, UPI where available) | R-CRT-02 | P1 | D-02, D-05 | partial: cash on delivery built; online needs D-02 | Methods per store; COD risk rules configurable |
| BL-ORD-01 | Order model with pricing snapshot, payment and fulfilment states, audited transitions | R-ORD-01 | P0 | BL-CRT-02 | done | Created only from validated checkout or trusted event |
| BL-ORD-02 | Order list/detail UI with timeline; connected-store orders as read-only external references | R-ORD-01, R-ONB-05 | P1 | BL-ORD-01 | done for native stores | External orders never edited without write scope |
| BL-ORD-03 | Build orders read model from `order_created`/`order_completed`/`order_cancelled` events for connected stores | R-ORD-01, R-EVT-07 | P1 | BL-EVT-03 | not started | Out-of-order events resolve to correct state |
| BL-ORD-04 | Order cancellation and notes | R-ORD-01 | P1 | BL-ORD-01 | done | Stock released; audited |
| BL-TAX-01 | Tax configuration per store (rules by country/region; HSN where relevant) | R-TAX-01 | P1 | D-05 | done; tax rules not reviewed by a professional (D-14) | Tax computed server-side; unverified codes never asserted |
| BL-SHP-01 | Shipping zones and rates; delivery estimate only from verified data | R-CRT-01 | P1 | D-05 | done | No invented delivery promise |

## EP-CUS — Customers, consent, promotions, content

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-CUS-01 | Customer model with identifiers and provenance; safe identity resolution from `customer_identified` | R-CUS-01 | P0 | BL-EVT-03 | partial: customers of native stores built; connected-store identities not | Uncertain identities never merged; tenant-isolated |
| BL-CUS-02 | Consent records (channel, purpose, source, timestamp), opt-out and suppression, marketing vs transactional | R-CUS-02 | P0 | BL-CUS-01 | not started | Phone number alone is not marketing consent. Integration |
| BL-CUS-03 | Customer and order timeline view | R-CUS-03 | P1 | BL-CUS-01, BL-ORD-03 | not started | Merges store, messages and support in time order |
| BL-CUS-04 | Customer data export and deletion | R-CUS-01, R-TEN-11 | P1 | BL-CUS-01, D-08 | not started | Verified completion; audit kept |
| BL-CUS-05 | Segments, Customer 360, suppression lists | R-CUS-04 | P2 | BL-CUS-01 | not started | Segment membership explainable |
| BL-CUS-06 | Verified reviews and product Q&A | R-CUS-05 | P2 | BL-ORD-01 | partial: verified reviews built, product Q&A not | Only verified buyers; no fabricated reviews |
| BL-PRM-01 | Coupons and discounts (expiry, scope, caps, eligibility, stacking), validated server-side | R-PRM-01 | P1 | BL-CRT-01 | done | Cap and expiry enforced under concurrency |
| BL-PRM-02 | Bundles, gift cards, advanced promotions | R-PRM-02 | P2 | BL-PRM-01 | not started | — |
| BL-CMS-01 | Pages and policies (returns, privacy, terms) with draft/publish/version/preview | R-CMS-01 | P1 | — | done | Publish verified; wired to publish checklist |
| BL-CMS-02 | Navigation, banners, FAQs, blog | R-CMS-01 | P2 | BL-CMS-01 | partly built: blog done (W2-5, `blog_posts`, `blog.write`/`blog.publish`, storefront /blog, sitemap, assistant); navigation, banners, FAQs not started | tests/integration/blog.test.ts, tests/e2e/blog.spec.ts |

## EP-FUL — Fulfilment and returns

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-FUL-01 | Manual shipment and tracking entry; fulfilment states | R-FUL-01 | P1 | BL-ORD-01 | done | No "delivered" without trusted source |
| BL-FUL-02 | Carrier adapter, normalised milestones, SLA exceptions | R-FUL-01 | P2 | D-10 | not started | Signature-verified carrier events; delay creates exception |
| BL-RET-01 | Return requests with eligibility, reason, evidence and approval | R-RET-01 | P2 | BL-ORD-01 | done | Policy validated server-side |
| BL-RET-02 | Refund flow integration with payments | R-RET-01 | P2 | BL-PAY-03 | not started | Provider-confirmed state before "refunded" |

---

## EP-AUT — Automation and messaging

### AUT — Automation engine (backend in progress by another agent)

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-AUT-01 | Workflow definition, version and execution data model in `schema-automation.ts` | R-AUT-01 | P0 | — | in progress | Tenant/store-scoped composite FKs; versioned; run history |
| BL-AUT-02 | Engine: trigger matching from events, conditions, delay scheduling, actions, stop conditions, retry policy | R-AUT-01, R-EVT-03 | P0 | BL-PLT-02, BL-AUT-01 | in progress | Deterministic; conditions re-check authoritative state before send |
| BL-AUT-03 | Idempotent executions: unique workflow key per store/cart/customer, frequency caps, no duplicate side effects | R-AUT-02 | P0 | BL-AUT-02 | in progress | Duplicate event never creates a second execution. Integration |
| BL-AUT-04 | Test mode: no live messages, no live order mutation | R-AUT-01 | P0 | BL-AUT-02 | in progress | Test run sends nothing; clearly labelled |
| BL-AUT-05 | Abandoned-checkout template with consent, eligibility, expiry and stop-on-purchase | R-AUT-03, R-AUT-04 | P0 | BL-AUT-02, BL-CUS-02, BL-MSG-01 | not started | Purchase, opt-out, expiry, no consent, anonymous each prevent sending. Integration |
| BL-AUT-06 | Order-confirmation and payment-confirmation templates | R-AUT-04 | P1 | BL-AUT-02, BL-MSG-01 | not started | Duplicate order event sends once |
| BL-AUT-07 | Workflow list and visual builder UI with activation review (audience, consent, frequency, stop rules) | R-AUT-08, R-UX-10 | P1 | BL-AUT-02 | not started | Draft/Active/Paused/Needs attention; pause explains queued runs. E |
| BL-AUT-08 | Run history UI: trigger, decision, suppression reason, action result, retry, trace (redacted) | R-AUT-06 | P1 | BL-AUT-02 | not started | Shows why a customer was skipped |
| BL-AUT-09 | Human approval step as a waiting state | R-AUT-07 | P1 | BL-AUT-02 | not started | Approval is not shown as failure; approver permission-checked |
| BL-AUT-10 | Additional templates (pending payment, feedback, repeat, restock, payment failure, win-back, replenishment) | R-AUT-05 | P2 | BL-AUT-06 | not started | Each has stop conditions and tests |
| BL-AUT-11 | Experiments and holdout groups | R-AUT-09 | P2 | BL-ANA-03 | not started | Incrementality reported with method |

### MSG — Messaging

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-MSG-01 | Provider-neutral channel adapter interface and message table with full lifecycle states | R-MSG-01, R-MSG-03 | P0 | BL-AUT-01 | not started | Accepted never shown as delivered. Unit + integration with fake adapter |
| BL-MSG-02 | First concrete channel adapter (email or WhatsApp) | R-MSG-02 | P1 | D-04 | not started | Provider approval and cost reviewed first |
| BL-MSG-03 | Provider status webhooks mapped to message lifecycle | R-MSG-03 | P1 | BL-MSG-02, BL-EVT-05 | not started | Out-of-order status handled |
| BL-MSG-04 | Opt-out handling (links, inbound stop), quiet hours, frequency caps, template rules | R-MSG-04 | P1 | BL-CUS-02 | not started | Opt-out stops all marketing within one cycle |
| BL-MSG-05 | Messages UI (status, templates, delivery records) | R-MSG-03 | P1 | BL-MSG-01 | not started | Real states only |
| BL-MSG-06 | WhatsApp Business Platform adapter, template management, service window | R-AIF-12 | P2 | D-04 | not started | No marketing without consent and approved template |

---

## EP-ANA — Analytics

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-ANA-01 | Merchant dashboard: event counts, workflow outcomes, "data as of" timestamp, date range, store, timezone, stale warning. Overview page today lists stores and next steps only | R-ANA-01, R-UX-08 | P1 | BL-EVT-03 | not started | Empty state when no data; no fabricated values |
| BL-ANA-02 | Funnel and order metrics with published definitions | R-ANA-02 | P1 | BL-ORD-03 | not started | Reconciles against source orders |
| BL-ANA-03 | Recovery attribution rules with window and method disclosed | R-ANA-03 | P1 | BL-AUT-05 | not started | Never labelled incremental |
| BL-ANA-04 | Conversion diagnostics, retention cohorts, LTV, contribution margin | R-ANA-04 | P2 | BL-ANA-02 | not started | — |
| BL-ANA-05 | Platform product metrics (time to first event, healthy-store share, workflow success rate) | R-ANA-05 | P2 | BL-PLT-18 | not started | Consistent definitions |

---

## EP-AST — Chat Everything assistant

Details: [ASSISTANT.md](ASSISTANT.md).

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-AST-01 | Action registry: typed actions (Zod input, permission, risk), executors call domain modules only; 36 actions across orders, catalogue, brand, storefront, SEO, settings, stores, domains, homepage design, WooCommerce, navigation | Founder requirement 2026-12 | P0 | — | done | Each action end to end on PGlite; per-role denial; cross-tenant names never resolve. A |
| BL-AST-02 | Orchestrator: validation, permission, confirmation cards for destructive/money/publish (10 min, single use, bound to user+tenant+conversation), 6-call bound, idempotent re-send, audit row per change, truthful states | same | P0 | BL-AST-01 | done | Confirmation lifecycle, atomic claim, max steps, audit and usage rows. A |
| BL-AST-03 | Built-in engine (English, Tamil, Tanglish) through the AI gateway; default, no provider | same | P0 | BL-AIG-01 | done | 100+ phrasings incl. unsafe and ambiguous. A |
| BL-AST-04 | Live model adapters (Gemini, OpenAI-compatible, Anthropic) with strict tool-call validation, timeouts, fallback to built-in with a notice | same; BL-AIG-06 | P0 | ADR-AST-02 | partial | Mocked-HTTP round trips, malformed output, timeout pass. Live Gemini smoke NOT VERIFIED (HTTP 404 / 503 / 429 on 2026-12-21) |
| BL-AST-05 | Merchant-owned AI key: encrypted, write-only, test connection, SSRF-safe custom address, `ai.settings.manage`, usage marked `merchant_key` | Founder requirement 2026-12; C-21 | P0 | — | done | Key never in responses, audit, logs; tenant A cannot read or use tenant B's key; SSRF cases. A. Real provider calls NOT VERIFIED |
| BL-AST-06 | Chat UI: `/app/assistant`, launcher in the shell, cards, confirmation card, chips, retry, history; "Set up by chat" on onboarding | same | P0 | BL-AST-02 | done | e2e desktop + mobile |
| BL-AST-07 | Voice: browser speech recognition (ta-IN, en-IN, en-US), editable transcript, optional spoken replies; server speech-to-text interface only | same | P1 | — | partial | Wrapper unit-tested with a mocked recogniser. Real microphone NOT VERIFIED |
| BL-AST-08 | Register remaining modules: order changes, team invitations, dashboard analytics, template apply, automations, customers; verified Gemini prices in the pricing table | same | P1 | BL-AIG-07 | not started | One file per module per ASSISTANT.md |

## EP-AI — AI gateway and governance

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-AIG-01 | Gateway core: request validation, tenant authorization (`ai.use`), tenant-scoped store check, secret/card redaction, size limits, per-tenant concurrency ceiling | R-AIG-01, R-AIG-08 | P0 | — | done | Foreign store rejected; secrets and card numbers redacted before provider; permissions enforced. A |
| BL-AIG-02 | Router: versioned preferences per task, capability, data-sensitivity approval, quality tier, input fit, cost ceiling, bounded fallback; circuit breaker and kill switch | R-AIG-03, R-AIG-05 | P0 | BL-AIG-01 | done | No fallback on permanent/policy errors; hung provider times out; no eligible provider is a recoverable error. A |
| BL-AIG-03 | Usage ledger: idempotent request id, atomic per-tenant cap reservation, estimated cost with pricing version, failed rows kept, prompts/outputs never stored | R-AIG-04 | P0 | BL-AIG-01 | done | Replay never meters twice; concurrent requests cannot exceed cap. A |
| BL-AIG-04 | Per-tenant monthly cap; overage policy defaults to block and is not settable by merchants; audited limit changes (`ai.manage`) | R-AIG-04, R-AIG-11 | P0 | BL-AIG-03 | done | Cap never silently becomes paid overage. A |
| BL-AIG-05 | Usage summary (by feature/model, estimated vs reconciled cost, pending reconciliation, threshold flag); no UI yet | R-AIG-06 | P1 | BL-AIG-03 | done | Tenant-isolated. A |
| BL-AIG-06 | Real provider adapters (OpenAI, Anthropic, Gemini) with contract tests; verify current official docs and terms and record the date | R-AIG-02 | P1 | D-03 | partial (assistant only, BL-AST-04; live calls NOT VERIFIED) | Auth, success, malformed, timeout, rate-limit, provider-error tests; keys only in server env |
| BL-AIG-07 | Pricing configuration tooling and verified initial prices (the `ai_pricing` table is empty; `addPricing` is internal-only) | R-AIG-04 | P1 | D-03 | not started | Each row has effective date and verification note; no assumed prices |
| BL-AIG-08 | Merchant AI Usage page with cap setting and threshold alerts | R-AIG-06 | P1 | BL-AIG-05, BL-UX-06 | not started | Shows included/consumed only when configured; estimates labelled |
| BL-AIG-09 | Persist circuit-breaker/kill-switch state and concurrency counters (in memory today, per process) | R-AIG-05 | P1 | BL-PLT-02 | not started | State survives restart and holds across processes |
| BL-AIG-10 | Platform-admin AI controls: provider health, enable/disable, pricing management with audit, reconciliation tools | R-AIG-07 | P2 | BL-PLT-18 | not started | No unrestricted prompt access |
| BL-AIG-11 | Untrusted-content handling: structured-output validation, prompt-injection defences, output sanitising | R-AIG-08 | P1 | BL-AIG-06 | not started | Injection test corpus does not trigger tool calls |
| BL-AIG-12 | Live commerce context tools (price, stock, order, policy) with freshness metadata and re-check before consequential actions | R-AIG-09 | P1 | BL-CAT-01, BL-ORD-01 | not started | Unverifiable state fails safely |
| BL-AIG-13 | AI governance settings: per-feature/channel toggles, retention of prompts/outputs, AI-vs-human labelling | R-AIG-11, R-AIG-12 | P1 | D-03, D-08 | not started | Toggle off blocks server-side |
| BL-AIG-14 | AI action-policy enforcement (read-only / reversible / consequential / destructive) for tool calls | R-AIG-10 | P1 | BL-AIF-08 | not started | Consequential tool call without approval is refused |

## EP-AIF — AI features (deferred; all depend on BL-AIG-06)

| ID | Task | PRD | Pri | Deps | Status |
|---|---|---|---|---|---|
| BL-AIF-01 | Product description assistance (merchant reviews; no silent overwrite) | R-AIF-04 | P1 | BL-AIG-06, BL-CAT-01 | done; needs an AI key |
| BL-AIF-02 | Image-based cataloguing (draft listings; human confirmation for tax/HSN and claims) | R-AIF-03 | P2 | BL-AIF-01 | not started |
| BL-AIF-03 | AI storefront builder | R-AIF-01 | P2 | BL-CMS-01 | not started |
| BL-AIF-04 | AI image editor | R-AIF-02 | P2 | BL-CAT-06 | partial: AI Product Studio built; needs an AI key for AI images |
| BL-AIF-05 | Semantic search with keyword fallback and zero-result insights | R-AIF-05 | P2 | BL-AIG-12 | not started |
| BL-AIF-06 | Recommendations | R-AIF-07 | P2 | BL-ORD-01 | not started |
| BL-AIF-07 | Merchant copilot (grounded insights, setup help) | R-AIF-14 | P2 | BL-AIG-12 | not started |
| BL-AIF-08 | Custom agents with tool allow-list, budget, approval thresholds, audit; multi-agent orchestration | R-AIF-08, R-AIF-09 | P2 | BL-AIG-14 | not started |
| BL-AIF-09 | Business knowledge base per tenant/store | R-AIF-10 | P2 | BL-AIG-06 | not started |
| BL-AIF-10 | Conversational shopping | R-AIF-15 | P2 | BL-AIF-08, BL-CRT-02 | not started |
| BL-AIF-11 | Multilingual voice search | R-AIF-06 | P2 | BL-AIF-05, D-05 | not started |
| BL-AIF-12 | Logistics exception intelligence | R-AIF-13 | P2 | BL-FUL-02 | not started |
| BL-AIF-13 | Industry agent templates, bots and prebuilt journeys | R-AIF-16 | P2 | BL-AIF-08 | not started |
| BL-AIF-14 | Agent-ready commerce interfaces (feeds, scoped APIs, agent identity, spending limits) | R-AIF-17 | P2 | BL-CAT-08, BL-AIG-14 | not started |

## EP-SUP — Support workspace (deferred)

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria |
|---|---|---|---|---|---|---|
| BL-SUP-01 | Conversation and message model; inbox with assignment, tags, SLA, notes | R-SUP-01 | P2 | BL-MSG-02 | not started | Tenant-scoped; send failures visible |
| BL-SUP-02 | Human takeover pauses AI and preserves context | R-SUP-02 | P2 | BL-SUP-01 | not started | AI never auto-sends without bounded policy |
| BL-SUP-03 | AI-drafted replies grounded in knowledge | R-AIF-11 | P2 | BL-SUP-01, BL-AIF-09 | not started | Staff edit/send; drafts labelled AI |

---

## EP-UX — App shell, status, design system

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-UX-01 | Authenticated app shell: sidebar, mobile drawer (focus management, Escape closes, full height), top bar with workspace and store switcher, sign-out; nav lists only built modules (Overview, Stores, Developer Center) | R-UX-01, R-UX-02 | P0 | — | done | Drawer regression covered. E |
| BL-UX-02 | Status vocabulary and `StatusBadge` (label + icon + tone) for store, integration, operation, event | R-UX-03 | P0 | — | done | Every DB status has metadata. U |
| BL-UX-03 | Authoritative status read (`/api/app/stores/:id/status`, tenant-scoped, 404 for foreign stores) with visibility-aware polling and backoff | R-UX-05 | P0 | — | done | Page updates without manual refresh. E |
| BL-UX-04 | Form feedback pattern: field errors, preserved input, duplicate-submit guard, reference id for internal errors (no stack traces), typed confirmation for disconnect, one-time secret panel | R-UX-04, R-UX-06 | P0 | — | done | Sign-up validation keeps input. E |
| BL-UX-05 | Breadcrumbs and consistent page templates across all pages (store page only today) | R-UX-01, R-UX-12 | P1 | — | in progress | UI quality pass |
| BL-UX-06 | Design tokens, one icon system, shared component library, concise microcopy; remove template-like patterns | R-UX-10, R-WEB-04 | P1 | — | in progress | UI quality pass; checked on rendered screens |
| BL-UX-07 | Responsive and accessibility audit (keyboard, focus, contrast, reduced motion, live regions) | R-UX-09 | P1 | — | in progress | UI quality pass; record desktop + mobile evidence |
| BL-UX-08 | Loading skeletons, empty and error states across pages | R-UX-12 | P1 | — | in progress | UI quality pass |
| BL-UX-09 | Write `docs/DESIGN.md` (tokens, components, copy rules); `globals.css` already references it but the file does not exist | R-UX-10 | P1 | BL-UX-06 | done | Document matches the code |
| BL-UX-10 | Notification centre, persistent banners for unresolved issues, preferences | R-UX-07 | P2 | BL-PLT-03 | not started | Tenant-scoped; critical notices cannot be muted |
| BL-UX-11 | Unsaved-changes warning and reusable confirmation dialog | R-UX-12 | P1 | — | not started | Switching store with edits warns |
| BL-UX-12 | Automated accessibility checks in e2e | R-UX-09 | P1 | BL-PLT-12 | not started | No critical violations on main pages |
| BL-UX-13 | "Data as of" and stale-data component for dashboards | R-UX-08 | P1 | BL-ANA-01 | not started | Warning past threshold |
| BL-UX-14 | Global search (only if real functionality and maintainable) | R-UX-02 | P2 | BL-CAT-01 | not started | Searches only authorized data |
| BL-UX-15 | Role-aware controls on existing screens (publish, integration actions, event log hidden by permission) | R-UX-11 | P0 | — | done | UI mirrors server rules; server still enforces. F, U |

## EP-WEB — Brand and website

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-WEB-01 | Homepage: "Commerce, Connected.", category statement, two equal CTAs, four pillars | R-WEB-01, R-WEB-02 | P0 | — | done | No invented claims. E |
| BL-WEB-02 | Sign-up and sign-in pages (CTA query `?path=create|connect`) | R-WEB-02 | P0 | — | done | E |
| BL-WEB-03 | Marketing pages: /features, /create-store, /connect-store, /ai, /industries (+/apparel), /operations, /developers, /security, /about, /contact, /roadmap, /legal/privacy, /legal/terms, site 404, sitemap, robots | R-WEB-05 | P2 | — | done (review + bug hunt by fresh agents pending) | Copy in `src/content/marketing/`, statuses in `status.ts`, contact details in `company.ts`. Legal pages are unreviewed drafts, `noindex`. Home and pricing still to be wired to `SiteHeader`/`SiteFooter`. U (banned claims, metadata) + E |
| BL-WEB-04 | Pricing page | R-WEB-05 | P2 | D-07 | done without prices (D-07) | No invented prices |
| BL-WEB-05 | Public documentation site (setup guides, API reference, troubleshooting) | R-WEB-06 | P2 | BL-DEV-05 | not started | Guides verified against a test store |

## EP-BIL — Metering, plans, billing

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-BIL-01 | Usage metering for events, jobs, messages, storage, API calls per tenant/store (AI units already metered under BL-AIG-03) | R-BIL-01 | P1 | BL-PLT-02 | not started | Idempotent; tenant-isolated |
| BL-BIL-02 | Plans and entitlements as configuration (no prices in code) | R-BIL-02 | P2 | D-07 | not started | Limits enforced server-side |
| BL-BIL-03 | Subscription billing provider integration, invoices | R-BIL-02 | P2 | D-02, D-07 | not started | Provider webhooks verified; founder approves cost |
| BL-BIL-04 | Merchant cost centre and budget alerts | R-BIL-02, R-AIG-06 | P2 | BL-BIL-01 | not started | Alerts before limits |

## EP-QA — Quality and release gates

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria · tests |
|---|---|---|---|---|---|---|
| BL-QA-01 | Unit and integration suites: 53 tests (crypto, state machines, permissions, rate limiter, accounts, native store, event intake, tenant isolation, AI gateway, hardening regressions) on in-memory PGlite | R-TEN-01, R-EVT-03 | P0 | — | done | `npm test` green |
| BL-QA-02 | Playwright suite on desktop and mobile Chrome: homepage, validation, both journeys end to end, API rejection, auth redirect, cross-tenant 404 | R-ONB-01 | P0 | — | done | 5 specs × 2 projects; requires a prior build. Not re-run in this documentation pass |
| BL-QA-03 | Threat model and security review checklist (phase 0 exit criterion; none exists in docs) | R-PLT-08 | P0 | — | in progress | Reviewed by a fresh security agent; findings tracked `docs/THREAT_MODEL.md` drafted per surface. Still needs a fresh security agent review. |
| BL-QA-04 | Test plan and pilot acceptance checklist | R-GTM-01 | P1 | — | not started | Covers Blueprint §14.3 pilot criteria |
| BL-QA-05 | Slow-network, timeout, unknown-outcome and partial-failure scenario tests from the status spec | R-UX-04, R-UX-06 | P1 | BL-PLT-02 | not started | Each scenario in VSS §15 has a test or a documented N/A |
| BL-QA-06 | Synthetic seed data for demos, clearly labelled, never in production | R-UX-10 | P2 | — | not started | Seed is opt-in and flagged |

## EP-GOV — Legal, privacy, validation (founder-gated)

| ID | Task | PRD | Pri | Deps | Status | Acceptance criteria |
|---|---|---|---|---|---|---|
| BL-GOV-01 | Privacy policy, terms, consent wording, retention periods for launch market(s) | R-PLT-10 | P0 | D-05, D-08 | not started | Founder-approved; legal review recorded |
| BL-GOV-02 | Provider data-processing review (AI, messaging, payment) before each go-live | R-AIG-08, R-PLT-10 | P0 | D-03, D-02, D-04 | not started | Written note per provider with data classes allowed |
| BL-GOV-03 | Merchant and shopper validation (interviews, pilot merchants) | R-GTM-01 | P1 | — | not started | Evidence kept separate from external research |

## EP-ADV — Deferred (parked, not silently dropped)

| ID | Task | PRD | Pri | Status |
|---|---|---|---|---|
| BL-ADV-01 | B2B price lists and quotations | R-ADV-01 | P2 | not started (phase 6) |
| BL-ADV-02 | Marketplace/multi-vendor, commission, settlement | R-ADV-02 | P2 | not started (phase 6) |
| BL-ADV-03 | Multi-store network, hyperlocal and quick-commerce | R-ADV-03 | P2 | not started (phase 6) |
| BL-ADV-04 | Native mobile apps, loyalty, ERP, suppliers/purchase orders, POS | R-ADV-04 | P2 | not started |
| BL-ADV-05 | Multi-touch attribution and predictive revenue | R-ADV-05 | P2 | not started |
| BL-ADV-06 | Enquiry/lead automation for non-commerce sites | R-ADV-06 | P2 | not started |
| BL-ADV-07 | Subscription / replenishment purchasing | R-ADV-07 | P2 | not started |
| BL-ADV-08 | Cross-store shared customer identity policy | R-TEN-09 | P2 | not started |

## Unified operations (BL-OPS-01..14)

Tracked in [UNIFIED_OPS.md](UNIFIED_OPS.md): channel on orders, locations, reservations, roles, POS, invoices, returns, audit centre, marketplace register, mobile navigation and Tamil/English.

## Growth Studio Phase G: brand and content knowledge profile (BL-GRW-G01..)

| ID | Task | Source | Pri | Status | Notes / evidence |
|---|---|---|---|---|---|
| BL-GRW-G01 | `brand_profiles` + `brand_profile_versions` (history is never edited by the app; enforced by app code and a source-scan test, not by a database trigger) (tenant_id, composite store FK, unique per store); migration 0015 | Gap analysis §4, Module 9 | P1 | done | `schema-brand.ts`; integration `brand-profile.test.ts` |
| BL-GRW-G02 | Service: get (no write), upsert (zod, control-char and HTML rejection, concurrency check), list versions, revert (new version), audit | Gap analysis §4 | P1 | done | `modules/brand-profile.ts`; unit + integration |
| BL-GRW-G03 | Permissions `brand.read` (owner/admin/manager/staff/analyst), `brand.manage` (owner/admin/manager) | CLAUDE.md rule 2 | P1 | done | unit + integration role matrix |
| BL-GRW-G04 | `buildAiBrandContext`: redacted, size-capped (20 products, 6000 chars), no stored prices/customers/orders; contact details and price-looking text removed; safety lines first and never trimmed | Gap analysis §4 | P1 | done | Not wired to any AI flow; no provider call exists |
| BL-GRW-G05 | `checkTextAgainstClaims` (whole-phrase, case-insensitive; regulated flag forces human review) and `brandProfileCompleteness` | Gap analysis §4 | P1 | done | `lib/brand-profile.ts`; unit |
| BL-GRW-G06 | Merchant page `/app/stores/[storeId]/brand` (mobile-first, chips, colour picker, history, restore) | Module 9 | P1 | done | e2e `brand.spec.ts` desktop + mobile 390 px |
| BL-GRW-G07 | Enforce claims checklist inside AI blog/creative publishing flows | Gap analysis §4 | P1 | not started | Needs the AI content flows (later phase) and D-03 |
| BL-GRW-G08 | Logo and brand image upload | Module 9 | P2 | not started | Blocked by D-11 (media storage); only a text description exists |
| BL-GRW-G09 | Tamil translation of the Brand page strings | D-15 | P2 | not started | All strings are in `brand/strings.ts` |
| BL-GRW-G10 | Fix B6/B18: AI context renders regulated flag and prohibited claims first, never trimmed; other sections trimmed with `[trimmed]`; `truncated` also true when the 20-product limit cut products | Review B6, B18 | P1 | done | integration `brand-profile-fixes.test.ts` |
| BL-GRW-G11 | Fix B7: contact scrub uses NFKC, maps Unicode digits to ASCII, Unicode email local parts, separator-aware phone runs | Bug hunt B7 | P1 | done | unit `brand-profile-fixes.test.ts` |
| BL-GRW-G12 | Fix B8: claim checker matches word-prefix for Tamil/Indic/Hangul, no boundary for CJK/Thai, whole word for Latin; combining-mark and punctuation edges; zero-width as word break; 200,000-char cap with `truncated` | Bug hunt B8 | P1 | done | unit |
| BL-GRW-G13 | Fix B9: approved vs prohibited conflict uses the checker's folding and containment, error names the pair | Bug hunt B9 | P2 | done | unit |
| BL-GRW-G14 | Fix B10: HTML check matches known event-handler names only (with a quote, or when `<` is present) | Bug hunt B10 | P2 | done | unit |
| BL-GRW-G15 | Fix B11: one-character claims allowed for non-Latin letters (e.g. CJK), counted by grapheme | Bug hunt B11 | P3 | done | unit |
| BL-GRW-G16 | Review 12/13/11: price-looking text stripped from product text; chip remove button 44 px; `loading.tsx`; wording "history is never edited by the app" plus source-scan test | Review #11-13 | P2 | done | unit; NOT VERIFIED: mobile browser check |
## Growth Studio phase A (BL-GRW-A01..): domains, publishing, SEO

Source: [ENHANCEMENT_GAP_ANALYSIS.md](ENHANCEMENT_GAP_ANALYSIS.md) modules 1 and 4. Decisions: ADR-GRW-A1..A7, D-GRW-A1.

| ID | Item | Status |
|---|---|---|
| BL-GRW-A01 | Custom domains: add, validate, DNS TXT ownership check (injectable resolver), honest SSL status, primary domain, instructions from `STORE_DOMAIN_TARGET`; `domain.manage` (owner/admin) | built and tested; real DNS/SSL **NOT VERIFIED** (needs hosting, D-GRW-A1) |
| BL-GRW-A02 | Publish / unpublish control on `/app/stores/[id]/domains` (reuses store status machine) | built and tested |
| BL-GRW-A03 | Public host resolution for verified domains (`/d/<host>`), www/non-www and primary canonical 308 | built and unit/integration tested; not run behind a real domain |
| BL-GRW-A04 | `seo_meta` (home, product, category, page; blog_post reserved), `seo.manage`, SEO preview, missing-title list at `/app/stores/[id]/seo` | built and tested |
| BL-GRW-A05 | Storefront metadata: title, description, canonical, robots, Open Graph, Twitter from `seo_meta` with fallbacks; Product JSON-LD from real data; noindex for draft/unpublished/cart/checkout/order | built and tested |
| BL-GRW-A06 | `sitemap.xml` and `robots.txt` per store (path and host mode, 5,000 URL cap) | built and tested |
| BL-GRW-A07 | Redirects: CRUD, loop/chain/external validation, applied to unknown paths | built and tested |
| BL-GRW-A08 | Platform-level `robots.txt` for the app host (`/app`, `/api`); blog_post SEO entity; image upload for Open Graph | not started |
| BL-GRW-A09 | Domain claim rule: unproven rows never block, one verified holder per hostname, 14-day expiry, "expired, add again", generic conflict copy (ADR-GRW-A8) | built and tested |
| BL-GRW-A10 | Domain re-verification: `last_verified_at`, `consecutive_failures`, `reverifyDueDomains`, optional worker step (`DOMAIN_REVERIFY_LIMIT`), "Last verified" in the UI | built and tested; real DNS **NOT VERIFIED** |
| BL-GRW-A11 | SSL-before-canonical (ADR-GRW-A9); sitemap/robots never use the request origin | built and tested |
| BL-GRW-A12 | Fail-closed custom-domain routing (needs valid `APP_URL` host), boot warning and production `ConfigError` | built and tested |
| BL-GRW-A13 | Caps under concurrency (500 redirects, 10 domains), `setPrimary` serialised, store row lock | built; PGlite regression tests pass; real-Postgres opt-in test passes against a local throwaway Postgres 16 |
| BL-GRW-A14 | Redirect normaliser (loops via query/slashes/case/encoding), sitemap noindex in SQL, apex suffix list, IDN acknowledgment, trailing-dot hosts | built and tested |
| BL-GRW-A15 | SEO field safety: app-host canonical only under `/s/<slug>`, hidden characters rejected, public https social image, CHECK constraints (migration 0017); `updateRedirect` removed | built and tested |

## Growth Studio phases B and C (BL-GRW-B01..): industry-aware homepage design engine

Source: [ENHANCEMENT_GAP_ANALYSIS.md](ENHANCEMENT_GAP_ANALYSIS.md) modules 6, 7, 8. Screen: `/app/stores/[id]/design`. Migration `0019_home_design.sql` (lead renumbers on merge).

| ID | Item | Status |
|---|---|---|
| BL-GRW-B01 | Versioned, validated design packs as data (`src/lib/design/packs/*`): palettes (AA contrast checked), type scale, spacing, radius, product card style, section order, mobile rules, imagery guidance, default copy. Apparel (fashion) and General retail packs; a new industry is one pack file | built and tested |
| BL-GRW-B02 | Section library, 9 types with 2 to 6 real layout variants each (hero has 6); server-rendered from real products, categories, orders and published pages; lettered panels instead of photos | built and tested |
| BL-GRW-B03 | Automatic composition: sections picked by pack and real data, sections without data hidden, draft stored per store (`store_home_designs`) | built and tested |
| BL-GRW-C01 | Merchant customization: show/hide, up/down order, layout choice, headline/text/button, chosen products and category, palette, footer; no CSS or HTML; links limited to real store routes or https | built and tested |
| BL-GRW-C02 | Save draft, desktop and phone preview (framed same-origin preview), publish, version history, rollback (`store_home_versions`, append-only); `storefront.design` (owner/admin/manager), `storefront.publish` (owner/admin); audit rows | built and tested |
| BL-GRW-C03 | Not built, shown as unavailable: hero image (no media library), editorial/blog, reviews/testimonials, newsletter signup, AI images | not started |
| BL-GRW-C04 | Second and third industry packs (Cosmetics, Electronics) | not started, needs founder pick (see gap analysis) |

## Review 2 fixes for domains, SEO and brand (RV2-01..)

Second independent review and bug hunt of the merged domains / SEO / brand pass. Regression tests: `tests/unit/review-fixes-2.test.ts`, `tests/integration/review-fixes-2.test.ts`. No migration.

| ID | Item | Status | Notes |
|---|---|---|---|
| RV2-01 | Expiry (14 days) applies only to never-verified rows; a once-verified, downgraded domain can be re-verified | done | `isExpiredClaim`, `domainHealth`, `verifyDomain`, `listDomains` |
| RV2-02 | Manual "Check DNS" on a verified domain follows the 3-miss rule; a hit resets the counter | done | `verifyDomain` |
| RV2-03 | A stale verified claim lapses when the real owner proves the name (holder re-checked, downgraded, one retry); re-verification defaults to 20 per pass when `DOMAIN_REVERIFY_LIMIT` is unset (0 = off) | done | `releaseStaleHolder`, `reverifyLimitFromEnv`, `.env.example` |
| RV2-04 | Redirect paths: one canonical form for Unicode and percent-encoded spellings (NFC), malformed escapes rejected, Location encoded | done | `lib/redirect-rules.ts` |
| RV2-05 | Contact scrub: Unicode dashes and underscore as separators, digits glued to letters, bounded input and linear patterns | done | `scrubContactDetails` |
| RV2-06 | Lone surrogates in brand and SEO text are a validation error | done | |
| RV2-07 | Claim checker: Arabic/Hebrew prefixes, Cyrillic/Greek lookalikes, invisible joiners, hyphen/underscore; UI note "best effort" | done | Warning-only; not complete for every script |
| RV2-08 | Single-character claims only for Han, Hiragana, Katakana, Hangul | done | |
| RV2-09 | SEO hidden characters: U+2061-2064, U+180E, U+3164, U+00AD added | done | ZWJ/ZWNJ stay allowed |
| RV2-10 | Canonical URL on app/store hosts needs the default port (or the deployment's own configured port) | done | `allowedCanonicalHosts` |
| RV2-11 | Domain cap ignores expired rows | done | `addCustomDomain` |
| RV2-12 | `/d/<host>/robots.txt` and `sitemap.xml` of a verified non-canonical host answer 308 to the canonical origin | done | |
| RV2-13 | Domain form resets the international-name box after a successful add | done | NOT VERIFIED: browser check |
| RV2-14 | Re-check batch: per-lookup timeout (0.5-5 s, default 4 s) and stop check before each lookup | done | `reverifyDueDomains` |
| RV2-15 | Document: with custom-domain routing ON only the `APP_URL` host is exempt | done | `docs/DEPLOY_DEMO.md`, `.env.example` |
| BL-ANL-01 | Merchant dashboard (`/app`, `/app/stores/[id]/dashboard`) and Usage screen (`/app/usage`), real data only | cost plan §5, UI spec | P1 | BL-ORD, BL-PLT-21 | done | Orders today/7d/30d, order value and paid per currency, average order, status counts, COD/awaiting payments, low/out of stock, best sellers, recent orders, connected-store event intake, checklist progress. Actions `analytics.read` (owner/admin/manager/analyst) and `analytics.operational` (adds staff; no amounts). Additive `tenant_limits` (read-only here; no defaults, "No limit set by platform"; warn only). Tests: unit `dashboard-range`, integration `dashboard`, e2e `dashboard.spec.ts`. **NOT VERIFIED:** real Postgres run; query plans on large data; Tamil copy (strings centralised in `src/lib/dashboard-copy.ts`) |
| BL-CHK-10 | COD risk controls per store: max COD order value, COD off for listed pincodes, optional "confirm by phone/WhatsApp before dispatch" flag on the order (no live messaging until D-04) | research (RESEARCH_FINDINGS R3) | P1 | BL-ORD-M6A | not started | India COD return-to-origin is far higher than prepaid |
| BL-CHK-11 | Checkout address quality: required pincode with format check, landmark field, inline errors | research R3 | P1 | BL-ORD-M6B | not started | Bad addresses drive failed deliveries |
| BL-CHK-12 | Prepaid nudge: show online payment first and an optional merchant-set prepaid discount once D-02 is chosen | research R3 | P2 | D-02 | blocked | Needs a payment provider |
| BL-UX-20 | Admin task shortcuts: top 5 daily tasks (add product, fulfil order, adjust stock, edit homepage, refund) reachable in at most 2 taps on phone | research R1 | P1 | UI redesign | not started | Merchant complaints: too many steps for common jobs |
| BL-PRC-01 | Pricing transparency screen: what is included, what usage is metered, no surprise fees; show merchant-key AI as "billed by your AI provider" | research R2 | P1 | D-07 | not started | Hidden-fee and app-cost complaints dominate competitor forums |
| BL-MED-01 | Media library: phone camera/file upload, content checks, WebP renditions, storage adapter (database / local-fs), per-organization cap, cached image route, storage usage measured | founder req. A; ADR-MED-1..3 | P1 | BL-CAT | done | Actions `media.manage`, `creative.use` (owner/admin/manager). Migration `0025_media_studio`. Tests: unit + integration `media-studio`, e2e `product-studio.spec.ts`. **NOT VERIFIED:** real Postgres run; object storage (D-11) |
| BL-MED-02 | Product images: attach, reorder, main photo, description, optional variant photo; storefront listing, product page and cart show real photos with fixed size, placeholder fallback | founder req. A | P1 | BL-MED-01 | done | Home-page design cards not yet (ADR-IND-1) |
| BL-STU-01 | Product Studio: one photo -> 5 "Enhanced" images (built-in, no AI, no cost), persisted jobs, provenance | founder req. A; ADR-STU-1,3 | P1 | BL-MED-01 | done | |
| BL-STU-02 | Guided "Add with photo" flow (Photo, Pick images, Details, Price and stock, Review), auto-saved drafts, classic form kept | founder req. A | P1 | BL-STU-01 | done | Checked at 393 px and 1280 px |
| BL-STU-03 | Product copy drafts: template draft from entered facts; claim guard; unknown facts become questions; size-guide draft from merchant measurements | founder req. A | P1 | Phase G | done | |
| BL-STU-04 | AI images and AI wording through the merchant's own AI key (Gemini, OpenAI-compatible) | founder req. A; ADR-STU-2 | P1 | AI key settings (other builder), D-03 | built, switched off | Adapters tested with mocked HTTP only. Lead wires `setTenantAiProviderResolver` on merge. **NOT VERIFIED:** any live provider call |
| BL-IND-01 | Industry AI add-on registry and "AI features" screen with truthful states | founder req. B; ADR-IND-1 | P1 | templates | done | |
| BL-IND-03 | Apparel virtual try-on: consent, photo, AI preview, caps, off by default | founder req. B; ADR-IND-2 | P1 | BL-STU-04 | built, needs AI key | Absent for shoppers until a key exists. **NOT VERIFIED:** live provider, real result quality |
| BL-IND-04 | Health/medical guided product finder | founder req. B; D-HLT-1 | P2 | compliance review | planned, not built | Must not start before D-HLT-1 |
| BL-MED-03 | Move photo storage to object storage + CDN; show photos on home-page design cards; logo upload (BL-GRW-G08) | D-11 | P2 | D-11, D-01 | not started | |
| BL-BUY-01 | Shopper accounts per store: sign up, email confirmation (link + password), sign in/out, forgot/reset password; own cookie and tables, never the merchant session | done | `buyer-auth.ts`, `auth/buyer-session.ts`, `schema-buyer.ts`, migration `0025_buyer_accounts` (lead renumbers). Unavailable (said so) when no email provider is configured (D-04) |
| BL-BUY-02 | Account area `/account` on every store address: overview, order history + detail, cancel request, saved addresses (max 10), profile, password change, offers switch, delete-account request | done | `components/storefront/account/*`, routes `s/[slug]/account`, `d/[host]/account` |
| BL-BUY-03 | Wishlist, search with price range + category + sort + paging, recently viewed (device only), buy again, checkout prefill | done | Search is a name match inside the store index; no full-text index yet (measure first) |
| BL-BUY-04 | Product reviews: delivered-order buyers only, merchant approve/hide (`reviews.moderate`), average only from approved reviews | done | `reviews.ts`, `/app/stores/[id]/reviews` |
| BL-BUY-05 | Merchant Customers list + detail (`customers.read`), buyer cancel request shown on the order | done | `customers.ts`, `/app/stores/[id]/customers` |
| BL-BUY-06 | Not built: review photos, review reply by merchant, address book at more than one country format, social sign-in, phone OTP sign-in, account deletion processing screen for the merchant | todo | Needs founder priority |

## Commerce essentials (BL-CE-01..)

Decisions: D-R1..R3, D-S1, D-T1, D-I1, D-F1. Migration `0027_commerce_essentials`.

| ID | Item | Status |
|---|---|---|
| BL-CE-01 | Coupons: percentage/fixed, minimum order, start/end in store time zone, total and per-customer caps, all/products/categories, enable/disable, usage report; apply/remove in cart and checkout | built and tested |
| BL-CE-02 | Delivery zones (countries, India states, postal-code prefixes), flat / free-over / weight rates, COD extra, store pickup, merchant-entered estimate; variant weight | built and tested |
| BL-CE-03 | Tax: inclusive/exclusive, India GST (CGST+SGST / IGST, HSN, product and category rates), rates by country/region, immutable order tax lines | built and tested; statutory review D-14 open |
| BL-CE-04 | Invoice: gap-free number at "shipped", seller details, printable HTML for merchant and buyer (private link) | built and tested |
| BL-CE-05 | Returns, exchanges, part refunds; restock or write-off; refund recorded (never "sent") | built and tested |
| BL-CE-06 | Tracking (carrier, number, https link), delivered; order placed/shipped/delivered/refunded emails queued in the outbox | built and tested; no real email provider, so nothing is delivered |
| BL-CE-07 | Team notes, tags, staff-entered (phone/WhatsApp) orders, cash on delivery only | built and tested |
| BL-CE-08 | Partial shipments (more than one parcel per order) | deferred |
| BL-CE-09 | Exchange creates the replacement order automatically | not started |
| BL-CE-10 | Per-customer coupon cap by verified contact | not started (needs buyer accounts) |
| BL-CE-11 | Refund sent through a payment provider | not started (D-02) |
| BL-CE-12 | Preview of totals on the staff order form before saving; choice of delivery method there (today: cheapest valid method) | not started |
| BL-CE-13 | Fresh reviewer and bug-hunter passes on BL-CE-01..07 | NOT VERIFIED: not run by the author |
| BL-ANL-02 | Merchant reports for native stores (`/app/stores/[id]/reports`): sales by day, orders by status, top products by sales and units, payment method, coupons, refunds, new vs repeat customers; 7/30/90 days or custom (max 366, store time zone); CSV per report (10,000 rows, formula-safe, audited) | cost plan §5, UI spec | P1 | BL-ANL-01 | done | Saved orders only; empty = "No data yet"; `reports.read` owner/admin/manager/analyst; `tests/integration/reports.test.ts`; e2e `reports.spec.ts`. Not built: connected-store reports, trends, scheduled exports |
| BL-PLT-26 | Platform entitlements editor (`/platform/tenants/[id]/limits`): view usage vs limit, set/remove the five `tenant_limits`, reason required, bounded, 3-way audit (migration 0029) | cost plan §5 Phase 4, D-07 | P1 | BL-PLT-22, BL-PLT-23 | done | Platform owner edits, read-only staff view; "Unlimited" = no row; no plan names/prices; `tests/integration/platform-limits.test.ts`. Browser check of this page NOT VERIFIED |
