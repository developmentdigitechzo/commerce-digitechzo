# Status

Plain-language snapshot of DigiTechzo Commerce as of 2026-12-13. Everything below was checked by reading the code and running the checks listed. Details: [BACKLOG.md](BACKLOG.md) (task list), [ARCHITECTURE.md](ARCHITECTURE.md), [DECISIONS.md](DECISIONS.md) (what we need from you).

## In one paragraph

The foundation is built and tested: merchants can sign up, create a draft store or connect an existing website, receive a one-time key, send real events, and see the connection turn "Connected" only after the first real event arrives. Tenants are separated in the database. The AI control layer (limits, cost tracking, provider choice) exists but talks to a fake provider only. Selling products (catalogue, cart, checkout, payments, orders), sending messages, and real AI are **not** available yet. Catalogue/inventory, the automation engine and a UI quality pass are being built by other agents right now and are not covered by the numbers below.

## What works today

| Area | What a merchant or developer can do | Backlog |
|---|---|---|
| Accounts | Sign up, sign in, sign out; passwords protected; sessions expire after 30 days; sign-in is throttled | BL-ACC-01..03 |
| Team roles | Five roles (owner, admin, manager, staff, analyst) with different permissions; enforced by the server | BL-TEN-02 |
| Separation of merchants | One merchant can never see another's stores, keys or events | BL-TEN-01 |
| Two start paths | Choose "Create a New Store" or "Connect Existing Store" on equal footing | BL-ONB-01 |
| Native store | Create a draft store (country, currency, time zone checked); setup checklist honestly shows unbuilt steps as unavailable; publish is blocked until required steps are done (they cannot be done yet) | BL-ONB-02, -03 |
| Connect a website | Custom website only. Get a key (shown once), rotate it, disconnect (type DISCONNECT), reconnect. WooCommerce and Shopify show "Not available yet" | BL-INT-01..03 |
| Events | A website can send 12 kinds of events; duplicates are ignored; bad or oversized requests are refused; events appear in a log (last 25) | BL-EVT-01, -02 |
| Live status | Store page shows connection health and refreshes itself, with a "Data as of" time | BL-UX-03 |
| Developer page | Sample request, response codes, rules | BL-DEV-01 |
| Usage counters (cost plan Phase 2) | Exact event counts per store per day, catalogue recount labelled reconciled, idempotent ledger for worker measurements. Unmeasured values show as not measured, never as zero. No screen yet and nothing is limited or blocked by it | cost plan §5 |
| AI control layer | Per-merchant monthly limit, no silent overage, cost estimates recorded, secrets and card numbers masked before any AI call, provider selection and failure handling. Fake provider only | BL-AIG-01..05 |
| Website | Homepage "Commerce, Connected." and sign-up/sign-in pages | BL-WEB-01, -02 |
| Audit trail | Key actions are recorded (no screen to view them yet) | BL-AUD-01 |
| Templates and capabilities (pending merge) | New native stores record configuration version 1 (Base). Merchants with owner/admin/manager roles can preview, apply and roll back the Apparel & Fashion template at `/app/stores/[storeId]/template`. Applying only adds what is missing unless the merchant chooses override; shipping and tax values are never changed. Apparel size/colour and fabric/care/fit are recorded as definitions only: product forms do not use them yet. Exchange-first returns, back-in-stock alerts, pre-orders and similar show as Planned | BL-TPL-01..07 |

## What is tested

| Check | Result on this commit |
|---|---|
| Type check (`npm run typecheck`) | Passed |
| Lint (`npm run lint`) | Passed |
| Automated tests (`npm test`) | 53 passed (unit 8, foundation 20, hardening 8, AI 17), about 25 seconds |
| Production build (`npm run build`) | Passed (one harmless warning about file tracing in the database setup) |
| Browser tests (`npm run test:e2e`, desktop and phone-size) | **NOT VERIFIED:** not run in this documentation pass (Playwright browsers not confirmed installed). 5 journeys x 2 screen sizes exist in the repo |
| Real Postgres database | **NOT VERIFIED:** all tests use the embedded PGlite database; the real Postgres/Supabase path has not been exercised |
| Mobile visual check | **NOT VERIFIED** here; covered only by the e2e suite above, which was not run |
| Fresh reviewer and bug-hunter agents on this documentation | Not applicable (documents only); they should review code changes, not this pass |

## What remains (headline view)

| Group | State |
|---|---|
| Native commerce: products, stock, cart, checkout, payments, orders, tax, shipping, storefront | Catalogue/inventory in progress; the rest not started; payment, tax and shipping wait on your decisions (D-02, D-05) |
| Automation (e.g. abandoned checkout recovery) | Engine in progress; templates, consent, screens and approvals not started |
| Messaging (WhatsApp/email) | Not started; waiting on D-04 |
| Event processing | Events are stored but not yet turned into orders, customers or analytics |
| Connectors | WooCommerce plugin and Shopify not started; encrypted credential storage required first (BL-INT-05) |
| Analytics dashboard | Not started; overview page shows no numbers on purpose |
| Usage screens, alerts, platform-admin view, limits, media/bandwidth measurement | Not started (cost plan Phases 3-5); storage and platform-admin decisions pending. Sandbox baseline in [BASELINE.md](BASELINE.md) is not a production measurement |
| Real AI providers and pricing | Not started; waiting on D-03 |
| Team invitations, email verification, password reset, audit viewer | Not started |
| Operations: hosting, backups, CI, logging, runbook, load test | Not started; hosting waits on D-01 |
| Billing and plans | Not started; waits on D-07 |
| Legal text and privacy | Not started; waits on D-06 |
| UI quality pass (breadcrumbs, design system, accessibility, empty/loading states) | In progress by another agent |
| Admin console for the platform team | Not started |

## Risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Hosting not chosen and never measured | Specs assume a 1 GB server; this build machine is about 16 GB, so it says nothing about real capacity | D-01, BL-PLT-09 |
| Limits and AI safety switches live in one process's memory | Running two server copies would split them | BL-PLT-07, BL-AIG-09 before scaling out |
| No automated backups or restore test | Data loss risk once real merchants exist | BL-PLT-10 |
| No CI | A bad change could merge unchecked | BL-PLT-12 |
| Events are never processed | Nothing downstream (automation, analytics) can react yet | BL-EVT-03 |
| Real-Postgres behaviour untested | Locking and concurrency could behave differently than in tests | BL-PLT-16 |
| No threat model document | Phase 0 exit needs one | BL-QA-03 |
| Launch market undecided | Tax, payments and messaging all depend on it | D-05 |
| Three agents are changing code at the same time | Merge conflicts and status drift; this document reflects the committed code only | Re-check STATUS after merges |
| Missing `docs/DESIGN.md` | Stylesheet refers to it | BL-UX-09 |
| Test sample text includes merchant-flavoured wording ("blue hijab") | Synthetic data only, but should stay generic | Reviewer to confirm |

## What we need from you

See section B of [DECISIONS.md](DECISIONS.md). The ones that block the most work: D-01 hosting, D-05 launch market and currency, D-03 AI providers and budget, D-04 first messaging channel, D-02 payment provider.
