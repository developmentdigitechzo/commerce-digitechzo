# Testing report

Run on the final tree on 2026-12-25 (embedded PGlite database, no network, no live providers).

| Check | Command | Real result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` | no errors |
| Lint | `npx eslint src tests` | no errors |
| Unit + integration | `npx vitest run` | Test Files 72 passed, 4 skipped (76); Tests 1379 passed, 7 skipped (1386); 0 failed |
| Production build | `npx next build` | Compiled successfully |
| Same suite on a real PostgreSQL 16 server (local, throwaway) | `TEST_PG_ADMIN_URL=postgres://… npx vitest run` | First run: 40 failed. After the fixes below: 1385 of 1387 passed in the full run; the 2 failures were wrong tests, corrected and rerun green (87 passed in those two files). Full rerun pending with the UI redesign |
| Postgres-only suites (`TEST_DATABASE_URL`) | orders, worker, automation, growth fixes, rate limit | 14 passed, 0 failed |
| End to end (desktop + mobile Chrome) | `E2E_PORT=4811 npx playwright test --trace off` | 143 passed, 1 skipped, 0 failed (5.9 min) |
| Migrations | `npx drizzle-kit check` | "Everything's fine" (0000 to 0031) |

## Independent passes (fresh agents, not the authors)

| Pass | Scope | Outcome |
|---|---|---|
| Reviewer 1 | assistant, media, buyer accounts, commerce essentials | 0 Critical, 1 High (AI endpoint SSRF) fixed; Medium/Low fixed or logged |
| Bug hunt 1 | same | 15 findings, all fixed except those listed in FINAL_COMPLETION_REPORT.md |
| Reviewer 2 | blog, counter billing / stock audit / day close, reports / activity / limits | 0 Critical, 1 High (void after a return double-restocked), Medium and Low; High and the Medium items fixed with tests |
| Bug hunt 2 | same | 15 findings; walk-in customer leak, activity cursor errors, blog edge cases fixed with tests; rest logged |

## What real PostgreSQL found

38 of the 40 failures had one cause: dates passed inside raw SQL crash under the network driver. On a hosted database the AI usage record, Reports and the platform overview would have failed. Fixed once, centrally, in `src/server/db/factory.ts`. The other 2 were tests that assumed one-at-a-time execution; the AI spending cap itself held.

## NOT VERIFIED

- Browser journeys on real Postgres, and any hosted Postgres (only a local server was used).
- Live AI: one live Gemini text call answered; full assistant, AI images and try-on were not run against live providers or a merchant key.
- Real WooCommerce store: tested against a fake store only.
- Real payments and email: none exist yet (founder decisions D-02, D-04).
- Manual keyboard-only pass, screen readers, printed receipts.
- Load test and backup restore on a real host (hosting undecided, D-01).
