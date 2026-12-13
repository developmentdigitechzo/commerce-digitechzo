# Threat model (BL-QA-03, first version)

Scope: what exists in this repository on 2026-12-13. STRIDE per surface. A control is listed only if it is in code **and** has a test named in the row; otherwise it is under "Gaps". Hosting is undecided (D-01), so network-level controls (WAF, TLS termination, firewalling, DDoS) are **not** covered and are listed as open. This document has **not** yet been reviewed by a fresh security agent (required by BL-QA-03): **NOT VERIFIED: independent review**.

Test references: **U** `tests/unit/core.test.ts` · **F** `tests/integration/foundation.test.ts` · **H** `tests/integration/hardening.test.ts` · **A** `tests/integration/ai.test.ts` · **O** `tests/integration/orders.test.ts` · **S** `tests/integration/storefront.test.ts` · **SU** `tests/unit/storefront.test.ts` · **OPS** `tests/unit/ops.test.ts`, `tests/integration/ops-*.test.ts` · **E-SEC** `tests/e2e/security-headers.spec.ts`.

## Trust boundaries

| Boundary | Untrusted side | Trusted side |
|---|---|---|
| Browser to merchant app (`/app/**`, server actions) | Merchant user, any logged-in tenant member | Server modules that call `authorize()` |
| Internet to event API (`/api/v1/events`) | Merchant's website server holding an API key | Intake that derives tenant and store from the key |
| Internet to public storefront (`/s/<slug>`, `<slug>.<root domain>`) | Anonymous visitor, crawler | Read-only public views |
| App to database | None (single trusted connection) | PostgreSQL; tenant filter enforced in services and by composite FKs |
| App to AI provider | Prompt content | Gateway redaction, cap, routing (fake provider only today) |

## Surface 1: Authentication and sessions

| STRIDE | Threat | Control (code) | Test | Residual risk |
|---|---|---|---|---|
| S | Credential guessing / stuffing | Throttle before hashing: per-IP and per-IP+email buckets, `src/server/actions/auth.ts`, `src/server/security/rate-limit.ts`; shared Postgres backend when `RATE_LIMIT_STORE=database` (`rate-limit-db.ts`) | H "sign-in throttle is per IP+email"; OPS rate-limit tests (incl. 60 concurrent callers on one bucket) | IP comes from the rightmost `X-Forwarded-For`; correct only behind one trusted proxy (host undecided). Memory limiter is per process |
| S | Account enumeration | Generic sign-in failure message, `src/server/modules/accounts.ts` | F "sign-in fails with a generic message" | Sign-up reveals duplicate email (needed for UX); no email verification yet (BL-ACC-04) |
| S | Stolen password database | scrypt hashes, `src/server/security/crypto.ts` | U "hashes and verifies passwords" | No password breach check, no MFA (not built) |
| T | Forged or fixed session | 256-bit random token; only its sha256 stored in `sessions`; sign-out deletes row | F "sign-out invalidates the session; garbage tokens resolve to null" | None known |
| T | Cross-site request forgery on server actions | Cookie `SameSite=Lax`, `HttpOnly`, `Secure` in production (`src/server/auth/session.ts`); Next.js server actions reject mismatched Origin/Host (framework behaviour) | **No dedicated test** | Relies on framework behaviour; add a test when hosting/proxy is known (X-Forwarded-Host handling) |
| R | Denied actions | Audit rows for key actions (`src/server/modules/audit.ts`) | F (store/integration audit assertions) | No audit viewer yet (BL-AUD-02) |
| I | Session leakage via logs | Logger redacts values and sensitive keys (`src/server/logging.ts`) | OPS "redacts seeded secrets in values and by key" | Other `console.error` call sites remain (BL-PLT-04 not fully done) |
| D | Hashing CPU/memory exhaustion | Throttle runs before scrypt | H sign-in throttle | Per-process memory limiter unless database store is enabled |
| E | Revoked member keeps access | Membership checked on each request | F "revoked membership removes tenant context immediately" | None known |

## Surface 2: Tenant isolation and authorization

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| I / E | Tenant A reads or writes tenant B's data | `tenant_id` on tenant tables; composite FK `(tenant_id, store_id)`; services filter by `ctx.tenantId`; foreign ids behave as missing (`not_found`) | F "tenant B cannot list, read, mutate or see events of tenant A's store"; O "another tenant sees nothing..."; O "the database itself refuses cross-tenant and cross-store references"; S "another tenant's store or page id behaves exactly like a missing one" | No Postgres row-level security (ADR-05: optional later). A new query that forgets the filter is the main risk; mitigated by review and per-table cross-tenant tests |
| E | Low role performs privileged action | `authorize(ctx, action)` and the role matrix, `src/server/tenancy/permissions.ts` | U permission tests; F "staff role cannot create stores"; S "role matrix" | Hiding UI is not relied on, but not every new action has a matrix test until reviewed |
| T | Tenant or store id taken from request body | Identity only from session or API key | F "an API key can only write into its own store, regardless of body content" | None known |
| I | DB error text leaks structure | Malformed ids become `not_found` | F "malformed ids are treated as not found" | Unhandled DB errors return a reference id only (`src/server/actions/result.ts`) |
| D | One tenant floods shared resources | Rate limits per IP and per key | H "per-key limit is applied by key id" | No per-tenant quotas (BL-PLT-08) |
| T | Rate-limit table abused by minting keys | Only resolved key ids and IPs become bucket keys; keys over 120 chars are hashed; rows pruned when full again | OPS "hashes over-long keys and stays bounded" | Many distinct IPs (IPv6 rotation) can grow the table until pruned; bounded by prune batch, not by a hard cap |

## Surface 3: Event API (`POST /api/v1/events`)

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| S | Guessed or stolen API key | Keys are random, only sha256 stored, shown once; rotation and disconnect revoke; failed-auth per-IP limiter (`src/app/api/v1/events/route.ts`, `src/server/modules/events.ts`) | F "rotating the key revokes the old one"; F "rejects bad keys..."; H "a key revoked by disconnect/reconnect cannot complete the new handshake" | Keys are bearer secrets: a leaked key can send events until rotated. No IP allowlist or request signing yet |
| T | Event body claims another store / tampering | Tenant and store come only from the key; strict envelope schema | F "an API key can only write into its own store" | Events are accepted, not verified against the merchant's real shop |
| R | Replay / duplicates | Idempotent on `event_id`; replay after 30 days still a duplicate | F duplicates test; H "replaying an accepted event after 30 days" | None known |
| I | Error responses leak internals | Fixed error codes, trace id only; failures logged with redaction, not returned | F error-path tests; OPS logger tests | None known |
| D | Floods, huge or hostile payloads | 32 KB cap (declared and streamed), content-type check, per-IP and per-key and failed-auth limits, NUL/depth checks | F "huge events"; H "poison payloads are a permanent 400" | Single-process memory limiter unless database store is enabled; no WAF |
| E | Suspended tenant keeps sending | Tenant/store status checked | H "events are refused for a suspended tenant" | None known |

## Surface 4: Public storefront

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| I | Draft, archived or other-store products visible; internal ids leak | Public views list only active sellable items; DTO has no internal ids or SKUs | S "shows only active products..."; S "public DTO exposes no internal ids" | None known |
| I | Unpublished store or connected-mode store reachable | Slug lookup returns nothing for unopened/connected stores; unopened stores answer "not open yet", `noindex` | S "connected stores have no public slug"; S "slug lookup..." | None known |
| T | Host header spoofing to reach another store | Strict host parse; `X-Forwarded-Host` ignored unless `TRUST_FORWARDED_HOST=true`; internal `x-sf-*` headers stripped from clients (`src/proxy.ts`) | SU host tests ("ignores X-Forwarded-Host unless explicitly trusted", "rejects malformed hosts", traversal) | Depends on the proxy in front being configured correctly once hosting is chosen |
| T | Stored XSS via merchant-entered text | Page text rendered by React (no HTML pipeline), JSON-LD cannot close its script tag; CSP forbids inline script without nonce and any third-party origin (`src/lib/security-headers.ts`, `src/proxy.ts`) | S "stores text verbatim (no HTML processing)"; SU "jsonLdString cannot close the script tag"; E-SEC "positive control: the policy really blocks injected inline script, event handlers and `<style>`" | CSP keeps `style-src-attr 'unsafe-inline'` (storefront theme variables use `style=""`); CSS injection is not fully excluded |
| T | Clickjacking | `frame-ancestors 'none'` plus `X-Frame-Options: DENY` on every response, storefront included | E-SEC "every response carries the security headers..." and unknown-storefront 404 check | Storefronts cannot be embedded anywhere (deliberate) |
| D | Search / pagination abuse | LIKE wildcards escaped, bounded page size and sort | S "search escapes LIKE wildcards ... bounded"; SU `escapeLike` | No public rate limit on storefront GETs (no CDN decided) |
| I | Indexability | Open stores are indexable (no `X-Robots-Tag`; previews and empty/search pages use `noindex` meta) | E-SEC asserts no `x-robots-tag` header; `render.tsx` metadata | Sitemap/robots.txt not built |

## Surface 5: Checkout and payments (modules only, no public checkout route yet)

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| T | Client-supplied prices | Totals computed from the catalogue; expected-total guard | O "price tampering is impossible", "the buyer's expected total guards against price changes" | No public route exists yet; when added it needs rate limiting, bot protection and CSRF review |
| T / R | Double submit, double order | Idempotency key per store; concurrent requests produce one order | O "concurrent requests with one key produce exactly one order", "idempotency keys are per store" | None known |
| T | Oversell | Row-locked stock decrement | O "cannot oversell the last unit under parallel checkouts"; opt-in real-Postgres test `orders-postgres.test.ts` (**NOT VERIFIED** here: needs `TEST_DATABASE_URL`) | PGlite serialises queries; real concurrency proven only by the opt-in test |
| S | Forged payment confirmation | Evidence must verify (HMAC for fake provider); wrong amount or wrong order refused | O "rejects forged, tampered and foreign evidence", "rejects a wrong amount..." | **No real provider exists** (D-02). Real webhook signature verification is not built. Fake provider refuses to run in production (O "the fake provider is unavailable in production") |
| I | Card data in logs or prompts | No card data stored; logger and AI gateway redact PANs (Luhn) | OPS logger test (card number); A "redacts secrets and card numbers" | Payment pages not built; PCI scope depends on the provider chosen |

## Surface 6: Worker route (not built)

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| S / E | Anyone triggers background work over HTTP | **No worker route exists.** Config reserves `WORKER_ROUTE_ENABLED` and requires `WORKER_SECRET` (32+ chars) when enabled (`src/server/config.ts`) | OPS "worker secret must be long enough and is not echoed" | When the route is built: constant-time secret compare (`safeEqual`), disabled by default, rate limit, no body trust. Automations currently never run (BL-AUT-FU) |
| D | Overlapping or runaway jobs | DB job runner design (BL-PLT-02, in progress) | Runner tests belong to BL-PLT-02 | Not covered here |

## Surface 7: AI gateway

| STRIDE | Threat | Control | Test | Residual risk |
|---|---|---|---|---|
| I | Secrets or card numbers sent to a provider | `redact()` on every prompt (`src/server/ai/redact.ts`, `service.ts`) | A "redacts secrets and card numbers before they reach the provider" | Pattern-based; unknown secret shapes and personal data are not caught. Fake provider only |
| I | Prompts or outputs stored | Ledger stores metadata only | A "prompts and outputs are never written to the ledger" | None known |
| D / E | Runaway spend | Monthly cap enforced atomically, per-request ceiling, no silent overage, concurrency limit | A cap, concurrency and ceiling tests | Breaker, kill switch and counters are per process (BL-AIG-09) |
| E | Cross-tenant use of AI | Tenant filter and permissions | A "enforces permissions server-side and tenant isolation" | None known |
| T | Prompt injection from merchant/customer text | Not mitigated beyond data minimisation | none | No AI feature acts on data yet; revisit with BL-AIF items |

## Surface 8: File upload (future, not built)

| STRIDE | Threat | Planned control | Test | Residual risk |
|---|---|---|---|---|
| T / I / D | Malicious file, path traversal, oversized upload, public bucket, stored XSS via SVG/HTML | Allowlist of types by content sniffing, size cap, random server-side names, tenant-prefixed storage, served from a separate cookieless origin with `nosniff`, no SVG initially, image re-encode, per-tenant quota | none (nothing exists) | Blocked on D-11 (storage). CSP currently allows `img-src 'self' data: blob:` only; it will need the media origin added deliberately |

## Platform and operations

| Threat | Control | Test / evidence | Residual risk |
|---|---|---|---|
| Missing or bad production configuration | Startup validation, fails fast with variable names and never values (`src/server/config.ts`, `src/instrumentation.ts`) | OPS config tests; manual check that `next start` with a bad URL refuses to boot and prints no secret | Validation covers only the variables listed in `.env.example` |
| Data loss | `scripts/backup.sh`, `scripts/restore-verify.sh`; steps in RUNBOOK | Run against a throwaway PostgreSQL 16 cluster: dump, checksum, restore, 34 tables and 13 migrations verified; truncated and checksum-failing dumps rejected | **Off-site copy, schedule and alerting do not exist.** PGlite (dev) is not covered by these scripts |
| Missing transport security | HSTS available behind `HSTS_ENABLED` (off by default); CSP `upgrade-insecure-requests` in production | OPS and E-SEC header tests (HSTS absent when flag is off) | TLS itself depends on the host (D-01). HSTS-on path covered by unit test only, not by an HTTPS e2e run |
| Vulnerable dependencies | None automated | none | No `npm audit`, secret scan or SBOM in CI yet (BL-PLT-14) |
| Unreviewed changes | `.github/workflows/ci.yml` defines typecheck, lint, test, build | Workflow file only; it has **not run** (not pushed) | Branch protection to make it blocking is a repository setting, not code |

## Open gaps (ordered)

| # | Gap | Backlog |
|---|---|---|
| 1 | Independent security review of this document and the code | BL-QA-03 |
| 2 | Real-Postgres run of the whole suite; today only the opt-in orders and rate-limit tests | BL-PLT-16 |
| 3 | Dependency and secret scanning in CI | BL-PLT-14 |
| 4 | Off-site backup, schedule, RPO/RTO, alerting | BL-PLT-10 |
| 5 | CSRF behaviour test once the proxy is known; trusted-proxy IP extraction | D-01 |
| 6 | Per-tenant quotas; shared AI breaker state | BL-PLT-08, BL-AIG-09 |
| 7 | Worker route and public checkout route need their own threat review when built | BL-PLT-02, BL-CHK |
