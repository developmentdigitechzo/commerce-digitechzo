# Quality standard: how we apply it

Source: [specs/Universal_Product_Quality_and_Execution_Standards.md](specs/Universal_Product_Quality_and_Execution_Standards.md) (v1.0, 13 Dec 2026). It is additive: it adds gates, it does not restart any module.
Honest limit (from the standard, section 23): zero bugs cannot be promised. The goal is fewer escaped defects, safe recovery and fast diagnosis.

## 1. What already satisfies the standard (evidence in repo)

| Standard | Where it is met today |
|---|---|
| 3, 5: no fake success, truthful status | `status.ts`, state machines, "unavailable" labels, publish checklist from real state |
| 7: server-side authz + tenant isolation | `authorize()` on service functions, composite FK, cross-tenant tests per module |
| 5: idempotency, double submit | idempotency keys on orders/events/usage, parallel-key tests |
| 5: money | integer minor units, no float arithmetic (`src/lib/money.ts`) |
| 8: migrations | versioned `drizzle/`, additive-only rule, regenerated on merge |
| 8: no silent data loss | worker leases, "needs attention" runs, paid-after-cancel recorded |
| 11: test layers | unit, integration, e2e (desktop + mobile), real-Postgres opt-in tests |
| 14, 15: ops | `/api/ready`, structured redacting logger, backup + restore-verify scripts, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` |
| 12: severity + regression test per bug | independent Reviewer + Bug Hunter passes; every fixed bug has a regression test |

## 2. Gaps against the standard (honest list)

| # | Gap | Standard | Plan |
|---|---|---|---|
| Q-01 | No feature register (requirement, design, code, tests, release, owner) | 18, 21 | Start `docs/FEATURE_REGISTER.md`; each module row is added at merge |
| Q-02 | No correlation/request id carried from request to log to job | 15 | Add id in `proxy.ts`, pass to logger and worker (planned, not built) |
| Q-03 | No support diagnostics view, no reconciliation jobs (payments, stock) | 14 | Needs platform admin login (decision pending) |
| Q-04 | No alerting; health only | 14, 15 | Needs hosting decision |
| Q-05 | Performance budgets not set; only a sandbox baseline | 10 | Set budgets with hosting; load test on the real host |
| Q-06 | Accessibility checked by code review and mobile e2e only; no automated a11y scan, no keyboard test | 9 | Add axe checks to e2e (dev dependency, free) |
| Q-07 | Restore tested on a throwaway PG16, not on the real host | 7, 13 | Re-test after hosting |
| Q-08 | Webhook signature verification only for the fake provider | 7 | Real provider after payment decision |
| Q-09 | Whole suite not run on real Postgres/Supabase | 8, 11 | Phase 7 of the delivery plan |
| Q-10 | Migration tests on realistic data volume | 11 | Add a seeded-volume test before launch |

## 3. Defect register (severity per standard section 12)

| ID | Sev | Item | Status |
|---|---|---|---|
| D-01 | S2 | Fake payment provider was gated only by `NODE_ENV`; a staging server without it could confirm fake payments | Fixed: needs `ALLOW_FAKE_PAYMENTS=true` outside tests; test added |
| D-02 | S3 | Buyer order lookup rejected a phone typed without the leading "+" | Fixed; test added |
| D-03 | S2 | Buyer lookup proof is order number plus email/phone (sequential numbers) | Fixed: unguessable order link token (192 bits, hash stored, constant-time compare, one not_found for every miss, rate limited). The number + email/phone fallback stays but is strictly rate limited and returns status and totals only (no name or address) |
| D-04 | S3 | Cancelling an order when stock is at the cap fails | Open, logged |
| D-05 | S3 | Storefront "From" price counts sold-out variants | Open, logged |
| D-06 | S3 | Bidirectional control characters accepted in text | Open, logged |
| D-07 | S3 | Some storefront links under 44 px tap size | Open, logged |
| D-08 | S2 | Unpaid online orders hold stock with no expiry | Open: needs worker job before a real provider |
| D-09 | S3 | Usage is bucketed by UTC day | Open, logged |
| D-10 | S2 | Automations have no scheduler wired to a host | Open: worker built, needs hosting cron |
| BR-01 | S2 | Brand AI context cut the regulated warning and "Never say" lines for a maximum-size profile (B6) | Fixed: safety lines first, never trimmed; test added |
| BR-02 | S3 | Brand AI context `truncated` ignored the 20-product limit (B18) | Fixed: query limit+1; test added |
| BR-03 | S2 | Contact scrub missed fullwidth/Indic digits, non-ASCII emails, "98765/43210" (B7) | Fixed: NFKC + digit mapping first; tests added |
| BR-04 | S2 | Claim checker missed Tamil/Indic inflections, zero-width splits and punctuation-edge claims; false hit before a combining mark (B8) | Fixed; 200,000-char input cap; tests added |
| BR-05 | S3 | Approved/prohibited conflict ignored containment and width/case forms (B9) | Fixed; test added |
| BR-06 | S3 | Plain text such as "Pay online = save 5%" rejected as HTML (B10) | Fixed: known handler names only; tests added |
| BR-07 | S3 | One-character claims such as 癌 rejected (B11) | Fixed: grapheme count; non-Latin single letter allowed |
| BR-08 | S3 | Price-looking text in product names reached the AI context although "no prices" was claimed | Fixed: stripped; wording now "no stored prices are sent" |
| BR-09 | S3 | Brand chip remove button 36 px; no loading state on Brand page | Fixed: 44 px; `loading.tsx` added. NOT VERIFIED: mobile browser check |
| BR-10 | S4 | `brand_profile_versions` is only app-enforced append-only (no DB trigger, so store cascade delete still works) | Accepted: wording is "never edited by the app"; source-scan test added |

Independent audit of the merged tree (13 Dec 2026): no S0/S1; authorization, tenant scoping and money math held up. Findings:

| ID | Sev | Item | Status |
|---|---|---|---|
| A1 | S2 | Failed database queries were logged with bound values (emails, phones, password hash) | Fixed: DB errors log name + SQLSTATE + constraint only; test added |
| A2 | S3 | Two processes migrating together on real Postgres could fail | Fixed with an advisory lock. NOT VERIFIED on real Postgres (auditor's repro needs a Postgres server) |
| A3 | S3 | Checkout and worker-tick limiters ignored `RATE_LIMIT_STORE=database` | Fixed: named limiters, shared take |
| A4 | S3 | Buyer lookup guessable by number + known email/phone | Fixed (same as D-03); tests in `order-token-expiry.test.ts` |
| A5 | S3 | Buyer can get stuck on "key already used" after a lost response | Open |
| A6 | S3 | Provider payment session created inside the DB transaction | Open, latent until a real provider exists |
| A7 | S3 | Some audit rows written outside the transaction of the change | Open |
| A8 | S3 | `staff` can record refunds, no confirm step | Open: add `orders.refund` + confirm (after Phase A/G merge, shared permissions file) |
| A9 | S3 | Home page described automation and analytics without a "planned" label | Fixed |
| A10 | S3 | Expired sessions never purged; per-account login attempt cap missing | Open |
| A11 | S3 | No error boundaries on storefront or root | Fixed: `s/error.tsx`, `global-error.tsx`. `loading.tsx` deliberately not added (it broke per-request CSP nonce rendering earlier) |
| A12 | S3 | Financial tables cascade-delete with the store | Open: switch to RESTRICT before any delete feature |
| A13 | S3 | Some secondary links under 44 px | Open (same as D-07) |
| A14 | S3 | `setActiveStore` did not check tenant itself | Fixed; test added |

Phase A (domains, SEO) review and bug hunt (13 Dec 2026), all fixed with regression tests in `tests/*/growth-phase-a-fixes*.test.ts` (migration 0017):

| ID | Sev | Item | Status |
|---|---|---|---|
| PA-1 | S1 | Domain squatting: a hostname was globally unique across all statuses, so any tenant could claim someone else's domain without proof and block the real owner | Fixed: only VERIFIED rows hold a hostname (partial unique index); unproven claims never block; unverified claims expire after 14 days (ADR-GRW-A8) |
| PA-2 | S2 | Domain verification never expired | Fixed: `last_verified_at`, `consecutive_failures`, `reverifyDueDomains` (24 h cadence, bounded, downgrade after 3 misses), optional worker step (`DOMAIN_REVERIFY_LIMIT`) |
| PA-3 | S2 | Sitemap/robots fell back to the request origin (attacker-controlled Host, cached 300 s) | Fixed: canonical base only, else 404; `Vary: Host` |
| PA-4 | S2 | `STORE_DOMAIN_TARGET` without a valid `APP_URL` host rewrote the app itself to `/d/<host>` | Fixed: routing fails closed; boot warning; production `ConfigError` |
| PA-5 | S3 | Concurrent `setPrimary` could surface a raw 500 | Fixed: store row lock + 23505 mapped to a clear conflict. Real-Postgres opt-in test written |
| PA-6 | S3 | Redirect cap (500) and domain cap (10) not enforced under concurrency | Fixed: transaction with store row lock; test fails before the fix on PGlite |
| PA-7 | S3 | Redirect loop check missed `/b/?x=1` and `//` variants; target and source used different normalisers | Fixed: one normaliser (collapse slashes, strip trailing slash before the query, lowercase path, canonical percent-escapes, no dot segments). Existing stored source paths with capitals no longer match; none are expected (feature unreleased) |
| PA-8 | S3 | Sitemap listed noindex products once a store had more than 5,000 noindex rows | Fixed: exclusion in SQL (`NOT EXISTS`); test with 5,200 rows |
| PA-9 | S3 | Apex detection wrong for `example.co.in`, `.com.au`, `.co.uk` | Fixed: small built-in suffix list (advice text only) |
| PA-10 | S3 | Whole-script look-alike (all-Cyrillic) names accepted | Known limitation, mitigated: unicode and punycode shown; explicit "I own this exact domain" box required only for international names |
| PA-11 | S2 | Canonical origin, redirects and sitemap pointed at a custom domain whose certificate was not confirmed | Fixed: platform address stays canonical until `ssl_status = active` (ADR-GRW-A9); UI copy added |
| PA-12 | S3 | Canonical URL accepted any app-host path; SEO text accepted bidi/zero-width characters; social image accepted http/localhost/IP; no DB checks on `seo_meta` | Fixed (app host only under the store's own `/s/<slug>`; invisible characters rejected; public https image host; CHECK constraints). Closes the SEO part of D-06; other text fields remain open |
| PA-13 | S3 | `example.org.` (trailing dot) did not resolve | Fixed |
| PA-14 | S4 | `updateRedirect` was an exported function with no UI or action | Removed with its tests (edit = delete and add again) |

Review 2 of the domains, SEO and brand pass (13 Dec 2026), regression tests in `tests/*/review-fixes-2.test.ts` (no migration):

| ID | Sev | Defect | Resolution |
|---|---|---|---|
| RV2-01 | S2 | A once-verified domain downgraded later was treated as an expired claim after 14 days and could never be re-verified | Fixed: expiry only when never verified |
| RV2-02 | S3 | One manual DNS check without a record downgraded a verified domain at once | Fixed: same 3-miss rule as the background check |
| RV2-03 | S2 | A stale verified claim blocked the real owner forever while re-verification was off by default | Fixed: owner's proof re-checks the holder and releases it; re-verification default 20 per pass |
| RV2-04 | S2 | Redirects with non-ASCII paths never matched (raw vs percent-encoded) | Fixed: one canonical NFC form; malformed escapes rejected |
| RV2-05 | S2 | Contact scrub bypassed by Unicode dashes and digits glued to letters | Fixed; input capped at 5000 characters inside the function |
| RV2-06 | S3 | A lone surrogate crashed a save with a raw database error | Fixed: validation error |
| RV2-07 | S3 | Claim checker missed Arabic/Hebrew prefixes, lookalike letters, invisible joiners, hyphen/underscore | Fixed best effort (warning only); known limit: not every script or lookalike is covered |
| RV2-08..15 | S3-S4 | Single-letter claims, SEO hidden characters, canonical port, cap counting expired rows, robots/sitemap on alias hosts, form state, hung DNS lookup, routing note | Fixed or documented, see BACKLOG RV2-08..15 |

Closing rule: a defect is closed only with a regression test or a written reason (standard section 12). 
## 4. Release gate (standard section 13) and what blocks launch today

| Gate | State |
|---|---|
| No open S0/S1 | none known; the audit above must confirm |
| Backups tested | partial (D-07 gap Q-07) |
| Monitoring and alerts | not built (Q-04) |
| Staged rollout, runbooks | runbook exists; staged rollout needs hosting |
| Payment, domain, SSL, webhooks, provider config verified | blocked on founder decisions |

## 5. Rules we follow from now on

1. Write acceptance criteria before code (in the backlog row).
2. Every module gets the 9-case test sweep (valid, invalid, boundary, empty, large, unauthorized, duplicate, interrupted, concurrent) plus a cross-tenant test.
3. A different agent reviews and attacks every change; builders never grade their own work.
4. Every merge updates docs, the feature register and this defect table in the same change.
5. Anything not run is written as `NOT VERIFIED: reason`.
