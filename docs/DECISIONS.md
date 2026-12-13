# Decisions

Two parts: **A. Decided** (ADR-style, settled by founder specs or by the build) and **B. Waiting for the founder**. Related: [PRD_CONSOLIDATED.md](PRD_CONSOLIDATED.md) conflict log (C-xx), [BACKLOG.md](BACKLOG.md), [ARCHITECTURE.md](ARCHITECTURE.md).

Standing rule: no paid service, production deployment, live messaging, domain/DNS change or destructive migration without founder approval.

## A. Decided

| ID | Decision | Why / source | Consequence |
|---|---|---|---|
| ADR-01 | Build from scratch in this repository; do not reuse the earlier Zuhi codebase | Founder confirmed; conflict C-01 | No copied code. Cost directive's "reuse Zuhi" is superseded |
| ADR-02 | One shared foundation (tenants, events, automation, AI, analytics) before either path deepens; both paths shown as equals | PRD vs Blueprint, C-02 | Native commerce modules follow the foundation |
| ADR-03 | Brand line is "Commerce, Connected."; no prices or plan names shown publicly | Brand directive, C-03, C-15 | Homepage uses it |
| ADR-04 | Modular monolith on Next.js 16 / TypeScript / Drizzle / PostgreSQL; PGlite for local and tests | Cost directive, C-08 | No microservices, no queue service yet |
| ADR-05 | Tenant isolation by `tenant_id` plus composite foreign keys plus mandatory service filtering; RLS optional later | Blueprint 10.3, C-18 | See ARCHITECTURE section 4 |
| ADR-06 | Event envelope follows the PRD (`event_id`, `event_name`, `schema_version`, `occurred_at`, `subject`, `data`); tenant and store come only from the API key | PRD wins, C-04 | Body-supplied tenant ids are rejected |
| ADR-07 | Custom website API is the first integration; WooCommerce next; Shopify after review | C-09 | Only the custom path exists today |
| ADR-08 | Secrets handling: API keys and sessions stored as hashes, shown once; no secret in code, logs or prompts | PRD 10, AI directive | Provider keys via server environment only |
| ADR-09 | AI spend: per-tenant monthly cap, overage blocked by default, costs always "estimated" until reconciled, no prompts or outputs in the ledger | AI integration spec | Merchants cannot enable paid overage by themselves |
| ADR-10 | Status truthfulness: Connected only after a real event; accepted is not delivered; unavailable features say so | Visibility spec | Setup checklist shows "unavailable", never "done" |
| ADR-11 | Integration has 9 states (includes revocation pending/unknown, not built yet) | Visibility spec wins over Blueprint, C-12 | |
| ADR-12 | The 1 GB host baseline is the design constraint until real hosting is measured | Cost directive, C-05 | Small pool, throttled hashing |
| ADR-13 | StoreHippo is reference-only; nothing copied from it or any other project | Founder rule | |
| ADR-14 | Work is done on session branches; Definition of Done requires fresh reviewer and bug-hunter agents and shown test evidence | CLAUDE.md | Unverified items are written as "NOT VERIFIED: reason" |
| ADR-15 | Brand profile is one live row per store plus a version history the app never edits or deletes (no DB trigger, so the store cascade still works); saves with no change create no version; a revert is a new version; audit logs hold field names only | Phase G; keeps history auditable and free text out of the audit log | Voice may be unset (not defaulted) so completeness is truthful; language list is a small curated set in `lib/brand-profile.ts` (no shared locale list existed); no file upload until D-11 |
| ADR-GRW-A1 | Publish/unpublish reuses the store status machine (`active` <-> `paused`); no separate publish table | Existing `storeTransitions` already allowed it; one source of truth | `unpublishStore` in `stores.ts`; publishing again re-runs the checklist |
| ADR-GRW-A2 | A custom domain is "verified" only when the TXT record `_digitechzo-verify.<host>` equals its own token. SSL is never marked active by the app; "Live" needs DNS verified AND SSL active, so no domain can show "Live" today | SSL cannot be proven from the app; Growth Studio gap analysis section 5 | `ssl_status` stays `unknown`; copy: "SSL is issued by the hosting provider; not verified yet" |
| ADR-GRW-A3 | The platform address is derived from the store slug and is not a database row; custom domains are rows. The platform address is primary unless a verified custom domain is set primary | Cannot go stale; matches `getPublicStoreBySlug` | `store_domains.kind` only holds `custom` today |
| ADR-GRW-A4 | A verified custom domain serves its store from `/d/<host>` (rewritten by `proxy.ts`) only when `STORE_DOMAIN_TARGET` is set; unset = custom-domain serving off. Non-primary or www/non-www variants answer 308 to the store's primary verified domain | Avoids capturing unknown hosts (provider URLs, health checks) before hosting is chosen | Env var documented in `.env.example` |
| ADR-GRW-A5 | Redirects are stored as 301/302 but Next.js sends 308/307 (same permanence). They apply only to paths that would otherwise be 404, so they never hide a live page. At most 500 per store, chains up to 3, no external hosts | Founder brief; framework behaviour | `store_redirects` table |
| ADR-GRW-A6 | Technical safety bounds, not plan limits: 10 custom domains per store, DNS checks 5 per burst then 1 per 30 s per store, 5,000 URLs per sitemap, 200 products listed in the SEO screen | Rule 10 (bounded work). No price or entitlement value was set | Change only on founder or measured need |
| ADR-GRW-A7 | SEO screen shows no ranking, search volume or traffic numbers; Open Graph image is a merchant-supplied https link until a media library exists (D-11) | Rule 4 (no fake metrics) | |
| ADR-GRW-A8 | Hostname claims: anyone may add a hostname and receives a per-row TXT token; only a VERIFIED row holds the name, and a hostname can be verified by one store at a time (partial unique index on verified rows, one row per store and hostname). Unproven rows never block anyone, expire after 14 days ("expired, add again"), and error copy never says who holds a name. Verified domains are re-checked every 24 h and downgraded after 3 consecutive missing records | Review finding PA-1 (squatting) and PA-2. Unproven claims were blocking real owners forever | Migration 0017 replaces the global unique constraint on `hostname` with a partial unique index (allowed: constraint swap, no data lost) |
| ADR-GRW-A9 | SSL before canonical: a custom domain becomes the canonical address (sitemap, canonical tags, host redirects) only when DNS is verified AND `ssl_status` is `active`. A verified-DNS domain is still served when requested directly. The UI says "Your own address becomes the main address after its certificate is confirmed." | Rule 4 (status truthfulness): we cannot vouch for a certificate we have not confirmed | `ssl_status` is never set by this module, so the platform address stays canonical until a hosting provider integration exists (D-GRW-A1) |

## B. Waiting for the founder

| ID | Question | Options and trade-off | Needed by | Blocks |
|---|---|---|---|---|
| D-01 | Where do we host the app and database? | Small VPS with self-managed Postgres (lowest fixed cost, we run backups); managed Postgres such as Supabase (less ops, recurring cost, can add row-level security); platform hosting such as Vercel (easy deploys, per-use cost, background jobs need extra design). Must be measured against the 1 GB baseline | Before any pilot | BL-PLT-09, -10, -11, -14, -16; BL-INT-05; BL-TEN-05 |
| D-02 | Which payment provider for native checkout? | Depends on launch country; need fees, payout times, refund and webhook behaviour verified in official docs | Before native checkout | BL-PAY-01..04, BL-BIL-03 |
| D-03 | Which AI provider accounts, and which data may go to each (sensitivity tiers)? Monthly spend ceiling? | OpenAI, Anthropic, Gemini each have different price and data-handling terms. Gateway is ready; prices are not loaded | Before any real AI call | BL-AIG-06, -07, -13; all AIF |
| D-04 | First messaging channel and provider (WhatsApp, email, other)? Also which email provider for sign-up verification and password reset | WhatsApp needs business verification, approved templates, per-conversation cost; email is cheaper but different consent rules | Before automation can send | BL-MSG-02..06, BL-ACC-04, -05, BL-TEN-03 |
| D-05 | Launch geography, currency and tax model: global-first or India-first (INR, HSN)? | Specs conflict (C-06). India-first needs GST/HSN rules and UPI/COD; global-first needs multi-currency and regional tax | Before checkout and tax design | BL-TAX-01, BL-SHP-01, BL-PAY-04, BL-GOV-01, BL-AIF-11 |
| D-06 | Legal and privacy: privacy policy, terms, consent wording, who is the data controller, which jurisdictions | Needs legal review; affects customer data, messaging consent, AI data handling | Before real merchant data | BL-GOV-01, -02 |
| D-07 | Plans and pricing | Blueprint names four plans as a hypothesis; no prices decided. Limits are configuration | Before billing or pricing page | BL-BIL-02, -03, BL-WEB-04, BL-ONB-10 |
| D-08 | Data retention and deletion rules: events, audit, disconnected stores, closed accounts, AI records | Longer retention helps support and audit; shorter reduces risk. Legal retention exceptions must be disclosed | Before pilot | BL-INT-09, BL-TEN-10, BL-AUD-04, BL-PLT-15, BL-CUS-04 |
| D-09 | Shopify partner programme and app distribution route | Needs founder account and review rules checked | Before Shopify connector | BL-INT-08 |
| D-10 | Shipping and carrier provider(s) | Depends on D-05 | Before carrier tracking | BL-FUL-02 |
| D-11 | File and image storage (product media, exports) | Local disk is cheapest but ties to one server; object storage adds cost | Before media upload | BL-CAT-06 |
| D-12 | Domain names and DNS ownership (app, storefront subdomains, email sending domain) | Founder-owned accounts only | Before pilot | BL-STF-02, BL-PLT-11 |
| D-13 | Overall monthly infrastructure budget ceiling | Gives hard limit for D-01, D-03, D-04, D-11 | Before first paid service | BL-PLT-20 |
| D-14 | Invoice format and tax layout for the launch market must be reviewed by a tax professional before documents are called invoices | Ship "receipt/bill" wording first; add statutory fields after review | Before invoices go live | BL-OPS-06; see UNIFIED_OPS.md |
| D-15 | Interface languages for first release | Tamil + English with a string layer | Before UX phase | BL-OPS-13 |
| D-16 | POS first release without offline mode and without printer/scanner hardware | Yes | Before POS | BL-OPS-05, -14 |
| D-GRW-A1 | Which host issues SSL certificates for merchant custom domains, and what DNS target (CNAME hostname or IP) should merchants point to? | Depends on D-01 hosting and D-12 domains. Until answered `STORE_DOMAIN_TARGET` stays empty, the domains screen says "not configured", and no domain can become live | Before pilot | BL-GRW-A01 (live custom domains) |
