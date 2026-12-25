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
| Native store | Create a draft store (country, currency, time zone checked); setup checklist honestly shows unbuilt steps as unavailable; checklist is derived from real state: payments (cash on delivery on), shipping and tax (merchant confirms review), policies (returns, privacy, terms published with own text); online provider shown as planned; store can be published once all are real | BL-ONB-02, -03, BL-ORD-M6B |
| Cart, checkout, orders (native) | Public cart (browser keeps only variant ids and quantities), checkout with cash on delivery, order confirmation page from saved state, rate-limited public actions; merchant orders list, detail, status steps, cancel, cash collected, refund record; checkout settings. Online payment works only with the fake test provider in development; no emails or WhatsApp are sent | BL-ORD-M6B |
| Order link and unpaid-order expiry | A buyer opens an order only through a private link (`/s/<store>/order/<token>`, shown once at checkout; only a hash is stored). Losing it falls back to order number + email/phone, which shows status and totals only. Online orders not paid within 30 minutes (store can change it; env default) are cancelled by the worker and their stock is released once. A payment that arrives afterwards is recorded as paid, the order stays cancelled and shows "Needs attention" so the merchant refunds it. Cash on delivery is never expired. **NOT VERIFIED**: real provider webhooks (none connected) | BL-ORD-SEC1 |
| Connect a website | Custom website: get a key (shown once), rotate it, disconnect (type DISCONNECT), reconnect. Shopify shows "Not available yet" | BL-INT-01..03 |
| Connect a WooCommerce store | Owners/admins enter the store address and read-only WooCommerce REST keys; keys are stored encrypted and never shown again (last 4 characters only). A real connection test decides "Connected"; a failure says why in plain words. Import of categories, products (up to 2,000), variations and the last 30 days of orders into a read-only copy labelled "From WooCommerce", with progress, problems and "partially completed" when something was skipped. Signed webhooks (orders, products) keep the copy current and turn order events into the shared event log. Disconnect deletes the keys, stops imports, refuses webhooks and keeps imported data read-only. Tested against a fake WooCommerce only: a real WooCommerce store is **NOT VERIFIED**. No WordPress plugin, no abandoned-cart capture, no scheduled reconciliation yet. Production needs `INTEGRATION_CREDENTIALS_KEY` | BL-INT-05, BL-INT-06 (partial), BL-INT-07 (partial) |
| Events | A website can send 12 kinds of events; duplicates are ignored; bad or oversized requests are refused; events appear in a log (last 25) | BL-EVT-01, -02 |
| Live status | Store page shows connection health and refreshes itself, with a "Data as of" time | BL-UX-03 |
| Developer page | Sample request, response codes, rules | BL-DEV-01 |
| Usage counters (cost plan Phase 2) | Exact event counts per store per day, catalogue recount labelled reconciled, idempotent ledger for worker measurements. Unmeasured values show as not measured, never as zero. No screen yet and nothing is limited or blocked by it | cost plan §5 |
| Chat Everything assistant | Every role can open the Assistant (button on every admin screen, or `/app/assistant`) and type or speak in English, Tamil or Tanglish: ask about orders and stock, add products, change price/stock, brand colours, theme and homepage sections, SEO, checkout settings, create a store step by step, check the publish checklist, publish/unpublish, compose/publish/restore the homepage design, WooCommerce status and import. Changes that cost money, publish or delete show a Confirm card first. Each tool still checks the person's role. Answers come from a built-in assistant (no AI provider, no cost) unless a live model is configured; owners and admins can save their own AI key at `/app/settings/ai` (stored encrypted, never shown again). Not by chat yet: order changes, images, team invitations, bulk edits. **NOT VERIFIED**: live Gemini (test calls returned 404/503/429), merchant keys against real providers, a real microphone | BL-AST-01..07 |
| AI control layer | Per-merchant monthly limit, no silent overage, cost estimates recorded, secrets and card numbers masked before any AI call, provider selection and failure handling. Fake provider only | BL-AIG-01..05 |
| Platform staff portal (BL-PLT-22) | DigiTechzo staff (not merchants) sign in at `/platform/login` and see: organizations, stores by status, orders in 7/30 days (counts), waiting jobs and database state, an organizations list (search, sort by orders or AI use, 50 per page) and a read-only organization page (stores, usage, AI cap vs use, action names, role counts). Never shows customer data. Off unless `PLATFORM_ADMIN_ENABLED=true`; no default account (create with `scripts/create-platform-admin.ts`). Read-only: no suspend/delete. CPU, memory, disk and bandwidth show "Not measured on this host". Two-step sign-in is required for every staff member: authenticator-app code after the password (set up at first sign-in), 10 one-time recovery codes, owner reset by server script only; production needs `PLATFORM_TOTP_KEY`. NOT VERIFIED with a real phone app or real Postgres | BL-PLT-22, BL-PLT-23 |
| Brand profile (Growth Studio Phase G) | Owners, admins and managers save how the brand sounds, customers, language, approved and prohibited claims, regulated flag, colours; every save is a version that can be restored; staff and analysts can view. Not yet used by any AI feature (none is connected); AI context builder and claim checker are ready and tested | BL-GRW-G01..06 |
| Dashboard and Usage (BL-ANL-01) | `/app` shows sales across stores; each store has a Dashboard (orders today/7/30 days, order value and paid per currency, status counts, payments to collect, low stock, best sellers, recent orders; connected stores show website event activity). Days follow the store time zone. Staff see counts only, no amounts. `/app/usage` shows measured products, stores, staff, orders, events, AI use and estimated AI cost; storage shows Not measured; limits show "No limit set by platform" unless the platform configured one, and only warn | BL-ANL-01 |
| Account lifecycle (invitations, email confirmation, password reset) | Owners and admins invite people by email at `/app/team` (owner: any role; admin: manager, staff, analyst), see pending invitations with truthful email status, resend (old link dies), revoke, change roles and remove members; the last owner is protected. Invited people open `/invite/<link>` and create an account or enter their password; they join only that workspace and see a limited menu. New sign-ups see an "Email not confirmed" banner; unconfirmed accounts keep working but cannot invite. "Forgot password" sends a one-time 1-hour link; using it signs the person out everywhere. **No email is actually delivered yet**: messages wait in an outbox (status queued/sent/failed/needs attention) and only a test provider exists, so the app says "email is not connected" and shows a copy-once invitation link for owners to share by hand. Real sending needs your email-provider decision (D-04) | BL-ACC-04, -05, -08, BL-TEN-03 |
| Homepage design engine (Growth Studio phases B+C) | Owners, admins and managers open Homepage design, pick an industry pack (Apparel & Fashion or General retail), get an automatic draft homepage built from real products, categories, orders and published pages (sections without data stay hidden), customise with simple choices (show/hide, up/down order, layout, text, button, chosen products, palette, footer), preview desktop and phone, and save the draft. Only owners and admins publish; every publish is a version with rollback; shoppers never see the draft. Until a design is published the old home page stays. Pictures, blog, reviews, email signup and AI images are shown as not available. Browser-framed preview uses a narrow same-origin exception to the no-framing rule | BL-GRW-B01..C03 |
| Website | Homepage "Commerce, Connected." and sign-up/sign-in pages | BL-WEB-01, -02 |
| Marketing site (BL-WEB-03) | Public pages: features, create a store, connect a store, Chat Everything (AI), industries and apparel, operations, developers, security, about, contact, roadmap, plus a site 404, `sitemap.xml` and `robots.txt` on the platform address. Every capability carries a label (Available / Early version / In development / Planned) set in one file, `src/content/marketing/status.ts`; update it when a capability merges. Contact page shows the approved company email, phones and two addresses (`company.ts`); no contact form. Privacy and Terms are first drafts marked "not yet reviewed by legal counsel" and hidden from search engines. No people names, customers, numbers or certifications. Home and pricing pages do not use the new header/footer yet | BL-WEB-03 |
| Audit trail | Key actions are recorded (no screen to view them yet) | BL-AUD-01 |
| Templates and capabilities (pending merge) | New native stores record configuration version 1 (Base). Merchants with owner/admin/manager roles can preview, apply and roll back the Apparel & Fashion template at `/app/stores/[storeId]/template`. Applying only adds what is missing unless the merchant chooses override; shipping and tax values are never changed. Apparel size/colour and fabric/care/fit are recorded as definitions only: product forms do not use them yet. Exchange-first returns, back-in-stock alerts, pre-orders and similar show as Planned | BL-TPL-01..07 |
| Platform safety baseline | Strict browser security rules (no outside scripts, no framing), a production start-up check that refuses bad settings, a readiness check (`/api/ready`), structured logs that mask secrets, optional shared rate limits for several servers, backup and restore-test scripts, a CI definition, a threat model and a runbook. All host-neutral; nothing deployed, nothing paid | BL-PLT-04, -06, -07, -10..12, -14, BL-QA-03 |
| Domains, publishing and search settings (Growth Studio phase A) | Owners and admins can add their own domain, get the DNS records to create, and check DNS; a domain counts as verified only when the ownership record is found. SSL is not verified by the app, so no domain is ever shown as "Live". Verified domains serve the store only when the platform operator sets `STORE_DOMAIN_TARGET`. Merchants can unpublish and republish the store (existing checklist still applies). Search settings: page title, description, hide-from-search, social sharing fields, redirects; storefront pages emit them as page metadata; published stores get `sitemap.xml` and `robots.txt` (cart, checkout and order disallowed); product pages carry structured data from real price and stock only. No ranking or traffic numbers. A hostname is held only by a verified domain (unproven claims never block anyone and expire after 14 days); verified domains are re-checked every 24 h when the worker step is enabled; a custom address becomes the main address only once its certificate is confirmed. Real DNS, SSL and host routing are **NOT VERIFIED** (no hosting yet). Review 2 fixes: a domain that was verified once can always be re-checked; one missed manual check no longer drops a verified domain; a stale ownership claim lapses when the real owner proves the name (re-checks default to 20 per worker pass); redirects work for non-English paths; hidden-character and look-alike-letter checks are stricter (best effort, warning only) | BL-GRW-A01..A15, RV2-01..15 |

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
| Automation worker (runs automations on their own) | Built and tested: bounded tick, leases, per-tenant fairness, quiet hours in the store time zone, runtime metering, stale-store usage recount. **Not running anywhere yet**: someone must call `POST /api/internal/worker-tick` from a scheduler or run `npm run worker` (needs `WORKER_SECRET` / Postgres). Messages go to a local test outbox only; no live provider (founder decision). No merchant screen for runs yet |
| Automation (e.g. abandoned checkout recovery) | Engine and worker built; templates screen, consent screens and approvals not started |
| Native commerce: real online payment, couriers, GST invoices, order messages | Not started; payment provider waits on your decision (D-02) |
| Automation (e.g. abandoned checkout recovery) | Engine in progress; templates, consent, screens and approvals not started |
| Messaging (WhatsApp/email) | Not started; waiting on D-04 |
| Event processing | Events are stored but not yet turned into orders, customers or analytics |
| Connectors | WooCommerce connect/import/webhooks built; WordPress plugin, cart capture, reconciliation and Shopify not started |
| Analytics dashboard | Built (BL-ANL-01): real-order numbers only; trends/forecasts, connected-store orders and exports not built |
| Usage screen (merchant, read-only, warns only), alerts, platform-side limit editing, media/bandwidth measurement | Merchant screen built (`/app/usage`, BL-ANL-01); rest not started (cost plan Phases 3-5); storage and platform-admin decisions pending. Sandbox baseline in [BASELINE.md](BASELINE.md) is not a production measurement |
| Real AI providers and pricing | Not started; waiting on D-03 |
| Audit viewer; in-app password change; real email delivery | Not started. Invitations, email confirmation and password reset are built (see the table above); delivery waits on D-04 |
| Operations: hosting, off-site backups and schedule, load test | Not started; hosting waits on D-01. Scripts, CI file, runbook and threat model exist (see above) |
| Billing and plans | Not started; waits on D-07 |
| Legal text and privacy | Not started; waits on D-06 |
| UI quality pass (breadcrumbs, design system, accessibility, empty/loading states) | In progress by another agent |
| Admin console for the platform team | Not started |

## Risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| Hosting not chosen and never measured | Specs assume a 1 GB server; this build machine is about 16 GB, so it says nothing about real capacity | D-01, BL-PLT-09 |
| AI safety switches live in one process's memory | Running two server copies would split them. Rate limits can now be shared via `RATE_LIMIT_STORE=database` | BL-AIG-09 before scaling out |
| Backups are scripts only: no schedule, no off-site copy | Restore was proven on a throwaway Postgres in the sandbox; data loss risk once real merchants exist | BL-PLT-10, D-01 |
| CI defined but never run | `.github/workflows/ci.yml` uses GitHub Actions minutes once pushed; making it a required check is a manual repository setting | BL-PLT-12 |
| Events are never processed | Nothing downstream (automation, analytics) can react yet | BL-EVT-03 |
| Real-Postgres behaviour untested | Locking and concurrency could behave differently than in tests | BL-PLT-16 |
| Threat model not independently reviewed | `docs/THREAT_MODEL.md` exists; Phase 0 exit needs a fresh security review | BL-QA-03 |
| Launch market undecided | Tax, payments and messaging all depend on it | D-05 |
| Three agents are changing code at the same time | Merge conflicts and status drift; this document reflects the committed code only | Re-check STATUS after merges |
| Missing `docs/DESIGN.md` | Stylesheet refers to it | BL-UX-09 |
| Test sample text includes merchant-flavoured wording ("blue hijab") | Synthetic data only, but should stay generic | Reviewer to confirm |

## What we need from you

See section B of [DECISIONS.md](DECISIONS.md). The ones that block the most work: D-01 hosting, D-05 launch market and currency, D-03 AI providers and budget, D-04 first messaging channel, D-02 payment provider.
