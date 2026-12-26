# Testing report

## Latest run, 2026-12-26 (after the second full bug hunt)

| Check | Real result |
|---|---|
| Typecheck, lint, production build | no errors |
| `npx vitest run` | Test Files 79 passed, 5 skipped (84); Tests 1460 passed, 8 skipped (1468) |
| Postgres-only suites | orders, worker, automation passed; orders rerun after the last fixes |
| End to end, full run on commit `06755b1` | desktop 105 passed; phone 103 passed, 2 skipped; 0 failed |
| End to end after the last five fixes | `hunt-fixes`, `hunt-fixes-2`, `commerce-essentials`, `catalogue` on both sizes: 38 passed |
| Second full bug hunt | 20 bugs, all fixed with tests |
| Fresh review of those fixes | 11 findings (1 High: a shopper with a full address could end with a pickup order), all fixed |
| Second pass by the same reviewer | the High, all Medium and most Low findings confirmed closed; 5 new (1 Medium), fixed with tests or by a store lock; those last fixes were tested but not reviewed again |

## Earlier run, 2026-12-25 (embedded PGlite database, no network, no live providers)

| Check | Command | Real result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` | no errors |
| Lint | `npx eslint src tests` | no errors |
| Unit + integration | `npx vitest run` | Test Files 76 passed, 4 skipped (80); Tests 1428 passed, 7 skipped (1435); 0 failed |
| Production build | `npx next build` | Compiled successfully |
| Same suite on a real PostgreSQL 16 server (local, throwaway) | `TEST_PG_ADMIN_URL=postgres://… npx vitest run` | 1428 passed, 7 skipped, 0 failed. The first such run, earlier the same day, had 40 failures (see below) |
| Postgres-only suites (`TEST_DATABASE_URL`) | orders, worker, automation, growth fixes, rate limit | 14 passed, 0 failed |
| End to end (desktop + mobile Chrome) | `npx playwright test --trace off` per project, in two copies | Full run: desktop 80 passed; phone 78 passed, 2 skipped; 0 failed. The item lookup and shopper sign-out changed after it; the counter and shopper-account journeys were rerun on both sizes: 31 passed, 1 skipped, 0 failed |
| Migrations | `npx drizzle-kit check` | "Everything's fine" (0000 to 0032) |

## Independent passes (fresh agents, not the authors)

| Pass | Scope | Outcome |
|---|---|---|
| Reviewer 1 | assistant, media, buyer accounts, commerce essentials | 0 Critical, 1 High (AI endpoint SSRF) fixed; Medium/Low fixed or logged |
| Bug hunt 1 | same | 15 findings, all fixed except those listed in FINAL_COMPLETION_REPORT.md |
| Reviewer 2 | blog, counter billing / stock audit / day close, reports / activity / limits | 0 Critical, 1 High (void after a return double-restocked), Medium and Low; High and the Medium items fixed with tests |
| Bug hunt 2 | same | 15 findings; walk-in customer leak, activity cursor errors, blog edge cases fixed with tests; rest logged |
| Interface review | every screen after the redesign | 18 findings (3 High), all fixed |
| Interface review 2 | the fixes above | 15 findings (5 High: a scan left out of a bill, answers wiped after a failed save), all fixed |
| Form review | the shared form helper `use-kept-form.ts` | 8 findings (2 High: a delivery zone lost a country on the second save), all fixed |
| Last check | the fixes above, by reading | 2 findings (a hanging lookup blocked billing; a failed shopper sign-out was silent), both fixed; that last fix was tested but not reviewed again |

## What real PostgreSQL found

38 of the 40 failures had one cause: dates passed inside raw SQL crash under the network driver. On a hosted database the AI usage record, Reports and the platform overview would have failed. Fixed once, centrally, in `src/server/db/factory.ts`. The other 2 were tests that assumed one-at-a-time execution; the AI spending cap itself held.

## NOT VERIFIED

- Browser journeys on real Postgres, and any hosted Postgres (only a local server was used).
- Live AI: one live Gemini text call answered; full assistant, AI images and try-on were not run against live providers or a merchant key.
- Real WooCommerce store: tested against a fake store only.
- Real payments and email: none exist yet (founder decisions D-02, D-04).
- Manual keyboard-only pass, screen readers, printed receipts.
- Load test and backup restore on a real host (hosting undecided, D-01).
