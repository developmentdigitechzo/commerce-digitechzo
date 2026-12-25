# PRD — Consolidated Requirements

One page that merges the ten founder specs in `docs/specs/` into stable requirement IDs. Build status lives in [BACKLOG.md](BACKLOG.md); architecture in [ARCHITECTURE.md](ARCHITECTURE.md); open decisions in [DECISIONS.md](DECISIONS.md). Where specs disagree, see the [Conflict Log](#conflict-log).

## How to read

**Tag.** `MVP` = needed for the first pilot release (PRD roadmap phases 0–3, Blueprint §14.1, Cost directive P0–P1). `Advanced` = later phase or after validation (PRD phases 4–6, Cost P2–P3, Blueprint §14.2 deferrals). Phase numbers are the PRD §15 phases (0 Discovery, 1 Secure SaaS + commerce core, 2 Connected store, 3 Buyer engagement, 4 Practical AI, 5 Agentic omnichannel, 6 Enterprise).

**Source keys.**

| Key | Document (in `docs/specs/`) |
|---|---|
| PRD | Complete_Product_Requirements_Document_Scratch_Build (original IDs `FR-*`, `AI-*`, `DX-*` kept) |
| BLB | Business_Logic_Blueprint |
| CST | Cost_Efficient_Architecture_Server_Control_Directive |
| BRD | Global_Brand_Positioning_Claude_Directive |
| VSS | Visibility_of_System_Status_Specification |
| UIN | UI_Interface_User_Navigation_Specification |
| AGX | AI_Agent_Execution_Directive_SaaS_Revised |
| BJR | 2027_Ecommerce_Buyer_Journey_Psychology_Behaviour_Report |
| AII | AI_Intelligence_Integration |
| VQ | Visual_Quality_Anti_Vibe_Coding |

Requirement language from the PRD document control section: MUST = release-blocking, SHOULD = expected, MAY = optional.

## Requirements

### TEN — Tenancy, identity, access

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-TEN-01 | Tenant (merchant org) is the primary isolation boundary; a tenant owns one or more stores. Every row, job, cache key, file, search record and AI retrieval is tenant-scoped (and store-scoped where applicable). | PRD §2.1, §10; BLB §10; AGX §2 | MVP |
| R-TEN-02 | Tenant and store identity are resolved server-side; never trusted from browser or request body. | PRD §8.4; AII §6; UIN §15 | MVP |
| R-TEN-03 | Sign-up verifies identity; first user becomes Owner of a new tenant with its own settings and usage ledger. | PRD §7.1; UIN §6.1 | MVP |
| R-TEN-04 | Secure authentication and sessions, rate-limited credential endpoints, secure headers; MFA for privileged roles where feasible. | PRD §10; BLB §11 | MVP (MFA: Advanced) |
| R-TEN-05 | Roles Owner, Admin, Manager, Staff, Analyst; Platform Super Admin is separate. Server-side permission matrix for every action; hiding UI is not authorization. | PRD §13, FR-TEAM-01; UIN §10 | MVP |
| R-TEN-06 | Team invitations (created/sent, accepted, expired), store-scoped access, access revoked when membership ends. | PRD FR-TEAM-01; VSS §5 | MVP |
| R-TEN-07 | Audit log for security-sensitive and administrative actions: actor, action, target, scope, time, before/after summary, trace id. | PRD §9–10; BLB §10.3 | MVP |
| R-TEN-08 | Multi-store: visible active tenant/store, safe store switcher, "All stores" only where aggregation is safe; automations never act across stores implicitly. | UIN §5; PRD §7.8 | MVP |
| R-TEN-09 | Customer identity is not merged across stores without a configured shared-identity policy and consent. | PRD §7.8, DX-02 | Advanced |
| R-TEN-10 | Platform Super Admin: separate route/layout, tenant lifecycle, plan/usage controls, health and audit; support access justified, time-bound, audited; no unrestricted impersonation. | PRD DX-10; UIN §11 | Advanced |
| R-TEN-11 | Data retention, export, correction, deletion and account closure, with disclosed legal-retention exceptions. | PRD §10; BLB §10.3; AGX §2 | MVP (policy) / Advanced (tooling) |

### ONB — Onboarding and store lifecycle

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-ONB-01 | Two equal first-class paths: Create a New Store and Connect Existing Store; more stores later subject to plan; each store has its own settings, health and activity. | PRD FR-ONB-01; BRD §4; UIN §6.1 | MVP |
| R-ONB-02 | Native store provisioning: profile (name, country, currency, timezone, language, contact), brand/theme/pages/navigation, catalogue (manual, CSV, AI-assisted), tax/shipping/payment/policies, preview, publish, draft versions. | PRD FR-ONB-02; UIN §6.2 | MVP |
| R-ONB-03 | A native store cannot be published with mandatory setup incomplete; preview and live use the same canonical data; publish status persisted. Steps for unbuilt modules are shown unavailable, never complete. | PRD FR-ONB-02; UIN §6.2; VSS §5 | MVP |
| R-ONB-04 | Connect existing store without migration: show requested scopes first, connection test, initial sync, webhook test, external-ID mapping, pause/reconnect/credential rotation/disconnect. | PRD FR-ONB-03; BLB §3.2; UIN §6.3 | MVP |
| R-ONB-05 | For connected stores the external platform stays the source of truth for checkout and orders unless an approved integration design says otherwise. | BLB §3.2; BRD §4; UIN §6.3 | MVP |
| R-ONB-06 | Stepper with save-and-resume, required/optional labels, validation per step; payment/tax/domain/shipping never marked complete unless verified. | UIN §6.2 | MVP |
| R-ONB-07 | Store lifecycle: Draft or Pending Authorization → Active only after mandatory configuration and connectivity checks; pause/archive/disconnect follow role checks, export and retention policy. | PRD §7.1 | MVP |

### INT — Integrations and developer platform

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-INT-01 | Integration Hub: connect, configure, monitor, disconnect; common lifecycle (initiate, authorize, bind tenant, store credentials, discover capabilities, sync, set up events, verify, activate, monitor, disconnect). | BLB §5; VSS §7; UIN §9 | MVP |
| R-INT-02 | WooCommerce first: DigiTechzo-branded plugin, secure connect/revoke, scoped REST access, signed webhooks, plugin-side cart/checkout capture (order webhooks alone cannot support abandoned-cart), sync health, event logs, retry, dedupe, reconciliation. | PRD §8.1, DX-05; BLB §5.1; CST §4 | MVP |
| R-INT-03 | Shopify via official app/OAuth after validating current scopes, review and distribution rules; minimum scopes; respect rate limits and source-of-truth. | PRD §8.2; BLB §15 phase 7 | Advanced |
| R-INT-04 | Custom website server REST API (server key, trusted order/payment/fulfilment/refund events). | PRD §8.3; BLB §6 | MVP |
| R-INT-05 | Custom website browser JS SDK (public site id only, consent-aware, never authoritative for orders/payments) and outbound signed webhooks (HMAC, timestamp, retry, delivery logs). | PRD §8.3; BLB §6.2; CST §4 (P2) | Advanced |
| R-INT-06 | Credentials encrypted at rest, never in browser code or logs; rotation and revocation; secrets shown once. | PRD §10; BLB §5.2, §11; UIN §9 | MVP |
| R-INT-07 | Connection health, data-sync health and capability availability are shown separately; never a green "Connected" when authorization expired or required webhooks are missing; distinguish API test from completed sync. | VSS §7 | MVP |
| R-INT-08 | Disconnect: confirm impact, revoke where supported, stop processing, apply retention choice, never delete merchant data silently; "revocation pending/unknown" if external outcome unconfirmed. | PRD FR-ONB-03; VSS §5, §7; UIN §9 | MVP |
| R-INT-09 | Low-frequency reconciliation against webhooks; manual replay requires permission and audit. | PRD §8.5; CST §7 | MVP |
| R-INT-10 | Map external IDs to canonical products, customers, orders and inventory; never overwrite external data without write scope. | PRD §2.1, FR-ONB-03 | MVP |
| R-INT-11 | Developer Center: site ids, public keys, server keys, SDK/API docs, schemas, test-event console, logs, replay, diagnostics; secrets/PII masked; key and replay operations audited. | PRD DX-04, §8.3; UIN §4 | MVP (keys, docs, log) / Advanced (console, replay) |
| R-INT-12 | Versioned adapters, SDK/API version support and deprecation policy; monitoring of third-party API changes. | BLB §6.7, §17 | Advanced |

### EVT — Event intake

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-EVT-01 | Canonical envelope: event_id, event_name, schema_version, tenant_id/store_id (server-resolved), source, occurred_at and received_at (UTC), subject identifiers, data, trace_id. | PRD §8.4 | MVP |
| R-EVT-02 | Allow-listed, versioned event names. Baseline: product_viewed, search_performed, add_to_cart, remove_from_cart, checkout_started, customer_identified, order_created, payment_completed, order_completed, order_cancelled, refund_created; extended journey events (payment_attempted/failed, order_fulfilled, delivered, return_requested, repeat_order, review_submitted…) added as modules ship. | PRD §8.3; BLB §6.4; BJR §8 | MVP (baseline) / Advanced (extended) |
| R-EVT-03 | Validate schema, dedupe by event id (concurrent duplicates stored once), idempotent replays, payload size and rate limits; permanent errors return 4xx so producers do not retry forever. | PRD §8.5; BLB §6.7; CST §6.2 | MVP |
| R-EVT-04 | Retry transient failures with exponential backoff and a maximum; persist dead-letter status visibly. | PRD §8.5; CST §7 | MVP |
| R-EVT-05 | Verify platform webhook signatures and timestamps; reject malformed and replayed requests. | PRD §8.5; BLB §11 | MVP |
| R-EVT-06 | Merchant event log shows minimum necessary data (no payloads by default), processing status, trace id. | PRD §8.5; UIN §9 | MVP |
| R-EVT-07 | Handle duplicate, delayed and out-of-order events; re-check authoritative order/payment state before any side effect. | BLB §17; PRD §7.4 | MVP |

### CAT / INV / CRT / PAY / ORD — Native commerce core

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-CAT-01 | Catalogue: products, categories, collections, brands, attributes, variants, SKU/barcode, media, SEO, price, tax class, channel visibility; draft/edit/archive, product history, uniqueness validation; AI-written fields stay draft until approved. | PRD FR-CAT-01, §7.2 | MVP |
| R-CAT-02 | Product lifecycle Draft → Pending Review (optional) → Active → Archived; SKU/variant uniqueness scoped to tenant/store; price, tax, stock, availability validated server-side. | PRD §7.2 | MVP |
| R-CAT-03 | CSV import/export and data portability with mappings, validation report and persisted job status. | PRD DX-11 | MVP |
| R-CAT-04 | Machine-readable product, policy and availability feeds for search, social and AI discovery; freshness monitoring. | BJR §6–7 | Advanced |
| R-INV-01 | Inventory by store/location: on-hand, reserved, committed, available, damaged; low-stock thresholds; prevent overselling by policy; reserve/release on defined states; reconcile external stock. | PRD FR-INV-01 | MVP |
| R-CRT-01 | Guest and authenticated cart; coupons, shipping, tax/fees, address, order review; server-side totals (no client price tampering); show full payable amount; delivery estimate only from verified data; idempotent checkout. | PRD FR-CART-01, §7.3; BJR §7 | MVP |
| R-CRT-02 | Guest checkout and merchant-configurable payment methods (e.g. COD, UPI where the market supports them); no dark patterns, fake urgency, hidden fees or pre-selected paid add-ons. | BJR §3.2, §5 | MVP |
| R-PAY-01 | Provider adapter, payment attempts with idempotency key, signature-verified callbacks, update only on trusted confirmation, safe retry, refunds, reconciliation; never store raw card data. | PRD FR-PAY-01, §7.3; BLB §11 | MVP |
| R-ORD-01 | Orders created only from validated checkout or trusted integration event; pricing snapshot, payment and fulfilment states, notes, cancellation, timeline; every transition audited. | PRD FR-ORD-01 | MVP |
| R-PRM-01 | Coupons and discounts with server-validated expiry, scope, caps, customer eligibility and stacking. | PRD FR-PROMO-01 | MVP |
| R-PRM-02 | Bundles, gift cards, advanced promotions. | PRD FR-PROMO-01 | Advanced |
| R-TAX-01 | Store-specific currency, tax, shipping and payment configuration; tax/HSN claims need human confirmation. | PRD §7.8, AI-CAT-01; UIN §6.2 | MVP |
| R-FUL-01 | Shipment, carrier, tracking, delivery, NDR and exceptions from trusted carrier events; delayed status raises an exception; never a false "delivered". | PRD FR-FUL-01, §7.7 | MVP (manual) / Advanced (carrier adapters) |
| R-RET-01 | Returns and refunds: request, eligibility, reason, evidence, approval, pickup, inspection, refund; states requested/approved/processing/provider-confirmed. | PRD FR-RET-01; BJR §7 | Advanced |
| R-CMS-01 | Store content: pages, banners, menus, FAQs, policies, blog, SEO; draft/publish/version/preview. | PRD FR-CMS-01 | MVP (pages, policies) / Advanced (blog, banners) |

### CUS — Customers, consent, buyer intelligence

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-CUS-01 | Customer profiles, addresses, order history, tags, channel identities; tenant-scoped with provenance per identifier; never merge uncertain identities; export/delete workflows. | PRD FR-CUS-01; BLB §8.1 | MVP |
| R-CUS-02 | Consent per channel/purpose with source and timestamp; opt-out and suppression; phone number is not marketing consent; marketing separated from transactional. | BLB §8.2; BJR §13 | MVP |
| R-CUS-03 | Unified customer and order timeline / buyer journey view across store, messaging and support. | PRD DX-01; BJR §7 | MVP |
| R-CUS-04 | Customer 360, segmentation and suppression lists. | PRD DX-02; UIN §4 | Advanced |
| R-CUS-05 | Buyer trust toolkit: verified review collection, product Q&A, seller identity, clear policies, transparent total cost. | PRD DX-06; BJR §7 | Advanced |
| R-ETH-01 | Ethical commerce rules: no fake scarcity, fake reviews, inflated reference prices, sensitive-trait inference or discriminatory pricing. | BJR §5, §13; BRD §9 | MVP |

### AUT / MSG — Automation and messaging

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-AUT-01 | Automation engine: trigger → conditions → delay → action → stop conditions → outcome, with retry policy, versions, test mode (no live messages or order mutation), run history, rollback; per-store or selected-store scope. | PRD DX-03, AI-JOURNEY-01; BLB §7.1 | MVP |
| R-AUT-02 | No duplicate side effects: unique workflow key per store/cart/customer, idempotent actions, frequency caps, bounded retries, stop on terminal states. | BLB §7.3; PRD §7.4 | MVP |
| R-AUT-03 | Abandoned cart is a candidate, not a fact: needs cart/checkout id, inactivity window, known identity and consented channel; re-check order/payment immediately before dispatch; stop on purchase, opt-out, expiry, invalid contact or max attempts; anonymous carts support only aggregate analytics; never invent a checkout link. | BLB §7.3; PRD §7.4; BJR §9 | MVP |
| R-AUT-04 | Starter templates: abandoned checkout, order confirmation, payment confirmation. | BLB §7.2, §14.1 | MVP |
| R-AUT-05 | Further templates: pending-payment reminder, post-purchase feedback, repeat purchase, restock notice, payment-failure recovery, win-back, replenishment. | BLB §7.2; BJR §9 | Advanced |
| R-AUT-06 | Decision and execution visibility: trigger, evaluated conditions, suppression reason, action result, provider state, retry count, trace; workflow enabled state distinct from run result. | VSS §8; UIN §8 | MVP |
| R-AUT-07 | Human approval is a visible waiting state; sensitive actions (refunds, order edits, financial commitments) require approval. | VSS §8; BLB §7.4; PRD §7.5 | MVP |
| R-AUT-08 | Visual workflow builder (connected steps, review screen before activation, pause with explanation of queued runs). | UIN §8; VQ §8 | MVP (basic) |
| R-AUT-09 | Experimentation hooks, feature flags, holdout groups for incrementality. | PRD DX-12; BLB §9 | Advanced |
| R-AUT-10 | Persisted operations queue (database-backed): idempotency key, bounded attempts, backoff, locks, stuck-job detection, per-tenant quotas, visible failed/dead-letter state. | CST §7; PRD §12.1; VSS §13 | MVP |
| R-MSG-01 | Provider-neutral channel adapter layer (WhatsApp, email, future SMS); no provider logic inside the engine. | BLB §8.3; PRD AI-CH-01 | MVP |
| R-MSG-02 | One approved channel for MVP, chosen after provider approval and cost review. | BLB §14.1; CST §4 | MVP |
| R-MSG-03 | Message lifecycle: draft, queued, submitted, provider accepted, delivered, read (if supported), failed, replied, opted-out, unknown; accepted is never shown as delivered. | VSS §8; BLB §8.3 | MVP |
| R-MSG-04 | Channel rules enforced in code: opt-in/out, approved templates, service window, quiet hours, frequency caps, per-channel enable/disable. | PRD AI-CH-01, AI-WA-01; BLB §8.2 | MVP |

### ANA — Analytics

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-ANA-01 | Merchant dashboard of events, workflows and outcomes with real data, date range, store, timezone, source coverage and a freshness timestamp; stale-data warnings; "real-time" only if the pipeline supports it. | BLB §14.1; VSS §9; PRD §11 | MVP |
| R-ANA-02 | Metric definitions published: orders, checkout starts, abandonment candidates, messages sent, delivery rate, recovered orders, attributed revenue (window and method disclosed), repeat purchase rate. | BLB §9; PRD §14 | MVP |
| R-ANA-03 | Attribution honesty: recovered revenue is not proof of incremental lift; no guaranteed-revenue claims. | BLB §9, §1.4 | MVP |
| R-ANA-04 | Conversion diagnostics (funnel, checkout errors, payment failures, search quality), retention intelligence (cohorts, LTV, contribution margin), never optimising conversion alone. | PRD DX-07, DX-08, §14; BJR §10 | Advanced |
| R-ANA-05 | Platform product metrics (time to first event, healthy-store share, workflow success rate, paid conversion, churn) segmented by path, integration, plan, volume. | BLB §18 | Advanced |

### AIG — AI platform (shared gateway)

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-AIG-01 | Shared AI layer between modules and providers; modules never call provider SDKs; authentication, tenant context, policy checks, prompt assembly, routing, retries, response normalisation. | AII §3; PRD AI-CORE-01 | MVP |
| R-AIG-02 | Provider adapters for OpenAI, Anthropic Claude and Google Gemini through official APIs; configurable model ids; verify current docs, pricing and data-use terms and record the date; promotional credits are not a cost basis. | AII §4 | Advanced |
| R-AIG-03 | Router: task-based, configuration-driven and versioned; capability and data-sensitivity checks; one provider per request; explicit, bounded, observable fallback; no parallel fan-out by default. | AII §5 | MVP |
| R-AIG-04 | Durable usage and cost ledger per request (tenant, store, user, feature, provider, model, units, estimate vs actual cost, pricing version, status, fallback); idempotent so replays never double-count; failed calls recorded; pricing is versioned configuration. | AII §7 | MVP |
| R-AIG-05 | Limits and reliability: per-tenant and global concurrency, request-size limits, timeouts, bounded retries with backoff and jitter, circuit breakers, loop/step/cost ceilings; do not report completion until the response is validated and persisted. | AII §10; CST §8 | MVP |
| R-AIG-06 | Merchant AI Usage area: period, usage by feature/model, allowance vs consumed (only when configured), threshold alerts, history without prompts; merchant cap; a blocked request is never silently converted into paid overage. | AII §8 | Advanced |
| R-AIG-07 | Platform-admin AI controls: provider health, enablement, routing and fallback rules, usage/cost dashboards, emergency disable, pricing management with audit, reconciliation tools; no unrestricted access to merchant prompts. | AII §9 | Advanced |
| R-AIG-08 | AI security and privacy: keys server-side only; redact secrets/card data/unnecessary personal data; classify data before sending; treat model output and retrieved content as untrusted; defend against prompt injection and cross-tenant contamination; no training on merchant data unless separately authorised. | AII §11; PRD §10, AI-GOV-01 | MVP |
| R-AIG-09 | Live commerce context: fetch price, stock, order and policy from authoritative services; re-check before consequential actions; never invent availability, delivery date, discount, payment or refund state; fail safely. | PRD AI-CORE-02 | MVP |
| R-AIG-10 | AI action policy: read-only within scope; low-risk reversible only if merchant enables; consequential/financial needs buyer confirmation or human approval; destructive/security-sensitive needs authorised human (some excluded from AI). | PRD §7.5; AII §11 | MVP |
| R-AIG-11 | AI governance: per-feature and per-channel toggles, usage/cost visibility, retention/export/delete of AI data, provider data-processing review, no unverified certification claims. | PRD AI-GOV-01 | MVP |
| R-AIG-12 | Label AI-generated vs human-authored content, with source context, approval state and result. | PRD §11; UIN §4 | MVP |

### AIF — AI features (all Advanced; phase 4–5 unless noted)

| ID | Requirement | Source |
|---|---|---|
| R-AIF-01 | AI storefront builder: branded editable draft from business inputs; versioned; owner approval to publish; no fabricated reviews or claims. | PRD AI-STOREFRONT-01 |
| R-AIF-02 | AI image editor: derivatives preserve originals, preview/compare/revert, flag edits that may change true colour. | PRD AI-IMAGE-01 |
| R-AIF-03 | Image-based cataloguing: structured draft listing; human confirmation for tax/HSN, dimensions, materials, safety claims; quotas and cost visibility for bulk jobs. | PRD AI-CAT-01; AII §12 |
| R-AIF-04 | Product content assistance and catalogue enrichment; merchant reviews every change; no silent overwrite. | AII §12 |
| R-AIF-05 | Semantic search: intent, synonyms, misspellings; deterministic filters; keyword fallback; zero-result insights; respects visibility. | PRD AI-SEARCH-01 |
| R-AIF-06 | Multilingual voice search; low-confidence speech never triggers a purchase; text fallback. | PRD AI-VOICE-01 |
| R-AIF-07 | Recommendations: similar, complementary, bundles, replenishment; consented signals; merchant exclusions; deterministic fallback. | PRD AI-REC-01 |
| R-AIF-08 | Custom agent workforce: role, instructions, knowledge, tool allow-list, budget, approval threshold, preview/publish/pause/rollback; every tool call audited. | PRD AI-AGENT-01 |
| R-AIF-09 | Multi-agent orchestration with bounded handoffs and minimum context. | PRD AI-ORCH-01 |
| R-AIF-10 | Business-trained knowledge per tenant/store; separate static knowledge from live lookup; refuse or escalate on missing/contradictory knowledge. | PRD AI-KNOW-01 |
| R-AIF-11 | Unified support workspace with AI drafts; AI never auto-sends unless a bounded merchant policy allows. | PRD AI-SUPPORT-01, §7.6 |
| R-AIF-12 | WhatsApp commerce and cross-channel AI (official platform/BSP, templates, consent); no card details in chat. | PRD AI-WA-01, AI-CH-01 |
| R-AIF-13 | Logistics exception intelligence; no silent label purchase or carrier change. | PRD AI-LOG-01, §7.7 |
| R-AIF-14 | Merchant/seller copilot grounded in approved docs and permission-filtered tenant data; grounded insights with date/store scope. | PRD AI-MSME-01; AII §12; UIN §4 |
| R-AIF-15 | Conversational shopping: add to cart only after buyer confirmation; provider-confirmed payment. | PRD AI-CONV-01 |
| R-AIF-16 | Industry agent templates, prebuilt industry bots and prebuilt journeys; cannot activate without required data/channel/knowledge. | PRD AI-IND-01, AI-BOT-01, AI-JOURNEY-01 |
| R-AIF-17 | Agent-ready commerce: structured product/policy feeds, scoped APIs, agent identity and permissions, spending limits, explicit approval, revocation, audit (architectural readiness now, full capability later). Autonomous purchasing is never a dependency for core value. | BJR §6, §11 phase 4 |

### SUP — Support

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-SUP-01 | Support inbox: conversations with channel, customer, assignment, queue, tags, SLA, notes, attachments; send failures visible. | PRD AI-SUPPORT-01, §9 | Advanced |
| R-SUP-02 | Human takeover preserves context and can pause AI; AI answers only when grounded, otherwise clarifies or escalates. | PRD §7.6 | Advanced |

### UX — Interface, status and visual quality

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-UX-01 | One authenticated app shell: sidebar (collapsible, drawer on mobile), top bar with tenant/store context, breadcrumbs, notifications, contextual help, account menu. | UIN §3, §12 | MVP |
| R-UX-02 | Navigation lists only implemented modules; no dead links, dead buttons, fake toggles or decorative filters; unavailable controls are marked unavailable. | UIN §4, §18; VQ §4 | MVP |
| R-UX-03 | Standard status vocabulary mapped to persisted state; legal transitions and terminal states enforced server-side; text plus icon, never colour alone. | VSS §3, §13 | MVP |
| R-UX-04 | Action feedback: immediate acknowledgement, success only after verified completion, duplicate-submit prevention, preserved input after recoverable errors. | VSS §2, §5 | MVP |
| R-UX-05 | Long jobs: persisted job id, state survives refresh/navigation, real progress only (never invented percentages), stalled-task handling, background task centre. | VSS §6; PRD §11 | MVP |
| R-UX-06 | Error UX: field-level validation, permission, timeout/unknown-outcome (check status before retry), provider, partial failure, rate limit; reference id; no stack traces or secrets. | VSS §10 | MVP |
| R-UX-07 | Notification centre (read/unread, grouping, preferences, persistent banners for critical issues), tenant-scoped. | VSS §11; UIN §13 | Advanced |
| R-UX-08 | Data freshness: "last updated"/"data as of", date range, timezone, active store, stale warnings; manual refresh only if real. | VSS §9 | MVP |
| R-UX-09 | Accessibility and responsiveness: keyboard, focus, labels, live regions, contrast, reduced motion; intentional mobile/tablet/desktop layouts, no horizontal overflow. | UIN §14; VSS §12; VQ §10 | MVP |
| R-UX-10 | Visual quality: shared design tokens and components, one consistent icon system, concise microcopy, tables for dense data, purposeful charts, no fake data, verified on rendered screens at breakpoints. | VQ §3–12; BRD §5 | MVP |
| R-UX-11 | Role-aware navigation and controls; server enforcement for every action. | UIN §10 | MVP |
| R-UX-12 | List/detail/form patterns: search, filter, sort, pagination, empty/loading/error states, unsaved-change warning, confirmation for destructive actions. | UIN §7 | MVP |

### WEB — Brand, website, documentation

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-WEB-01 | Brand: "DigiTechzo Commerce"; category "Intelligent Commerce Operating Platform"; tagline "Commerce, Connected."; positioning "The intelligent operating platform for modern commerce."; no competing tagline without founder approval. | BRD §2 | MVP |
| R-WEB-02 | Homepage states the platform in the first screen with two equal CTAs (Create a New Store, Connect Existing Store) that lead to working flows; four pillars (Commerce Infrastructure, Unified Integrations, Intelligent Automation, Commerce Intelligence). | BRD §3–4, §7 | MVP |
| R-WEB-03 | Copy rules: professional international English; no fabricated customers, testimonials, offices, certifications, uptime, statistics or guaranteed outcomes; no claim of an integration, AI ability or security control that is not implemented and tested. | BRD §1, §9–10; BLB §13 | MVP |
| R-WEB-04 | Visual direction: deep navy, white, graphite plus one restrained accent; accessible semantic status colours. | BRD §5; VQ §5 | MVP |
| R-WEB-05 | Marketing site pages (platform, outcome-based features, integrations with honest availability, use cases, security and trust, pricing, docs, company/contact) published only when content is factual. | BRD §7; BLB §13 | Advanced |
| R-WEB-06 | Documentation: setup guides, integration docs, API reference, troubleshooting. | BRD §7; UIN §13 | Advanced |

### BIL / PLT — Billing, cost control, operations

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-BIL-01 | Usage metering per tenant/store: events, jobs, messages, AI units, storage, API calls; quotas with soft/hard limits and alerts before overage; no unlimited promises. | CST §8–9; BLB §12; PRD DX-09 | MVP (metering) |
| R-BIL-02 | Plans, entitlements, subscription billing, invoices, overage handling, merchant cost centre. Plan names Starter/Growth/Business/Enterprise are a hypothesis; no invented prices. | BLB §12; AII §2, §8; PRD DX-09 | Advanced |
| R-PLT-01 | Modular monolith, one primary database, database-backed queue; no microservices, Kubernetes, Redis, Kafka, Elasticsearch, extra databases, local models or GPU without measured need and founder approval. | CST §3, §5; PRD §1.3, §12.1 | MVP |
| R-PLT-02 | Bounded resources: low configurable worker concurrency, batching, pagination, request/upload limits, timeouts, no whole-catalogue loads, log rotation, temp-file cleanup. | CST §6–7 | MVP |
| R-PLT-03 | Per-tenant rate limits, concurrency caps and quotas so one tenant cannot starve others; rate limiting that remains correct if more than one process runs. | CST §9 | MVP |
| R-PLT-04 | Monitoring and cost visibility: CPU, memory, disk, DB size, queue depth/oldest job, failure rate, provider spend; budget alerts; monthly cost report and cost register. | CST §10, §14 | MVP |
| R-PLT-05 | Backups stored separately from the app server, restore-tested, with documented schedule, RPO and RTO; safe migrations with rollback plans. | PRD §12.2; CST §11 | MVP (release gate) |
| R-PLT-06 | Scale only on measured triggers; upgrade proposals show evidence, smallest option and monthly cost; no autoscaling or paid add-ons by default. | CST §12–13 | MVP (process) |
| R-PLT-07 | Paid-service approval gate: purpose, fixed and variable cost, unit pricing, limits, alternatives, data implications, estimated usage; founder approval before purchase, production activation or irreversible migration. | PRD §12.3, §16.3; CST §12 | MVP (process) |
| R-PLT-08 | Security baseline: HTTPS, secure headers, input validation, dependency review, least privilege, secrets management; never store raw card data; no unverified ISO/SOC/PCI claims. | PRD §10; BLB §11; AGX §8 | MVP |
| R-PLT-09 | Load tests representative of MVP volumes before choosing the deployment size; document known limits in plain language. | CST §14–15; PRD §12.2 | MVP |
| R-PLT-10 | Legal and privacy review for launch markets: consent wording, retention, provider data-processing terms, tax, messaging and payment obligations. | PRD §17; BLB §8.2 | MVP (decision) |

### ADV — Deferred business models and scope

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-ADV-01 | B2B: price lists, quotations. | PRD AI-MODEL-01 | Advanced (phase 6) |
| R-ADV-02 | Marketplace/multi-vendor: vendor onboarding, commission, settlement (not promised until separately validated). | PRD AI-MODEL-01; BLB §14.2 | Advanced (phase 6) |
| R-ADV-03 | Multi-store network, hyperlocal and quick-commerce. | PRD AI-MODEL-01 | Advanced (phase 6) |
| R-ADV-04 | Native mobile apps, advanced loyalty, ERP, suppliers/purchase orders, POS and offline channels. | BLB §14.2; AGX §2; PRD §2 | Advanced |
| R-ADV-05 | Complex multi-touch attribution and predictive revenue claims. | BLB §14.2 | Advanced |
| R-ADV-06 | Lead/enquiry automation for non-commerce websites. | BLB §2 | Advanced |
| R-ADV-07 | Subscription/replenishment purchasing (only with clear consent and cancellation). | BJR §4 | Advanced |

### GTM — Validation process

| ID | Requirement | Source | Tag |
|---|---|---|---|
| R-GTM-01 | Validate before broad build: merchant interviews, shopper journey tests, demos, three or more pilot merchants with weekly review. Targets in BLB §16.2 (20–50 prospects, 10–20 conversations, 5–10 demos, 3 pilots) and BJR §11 (15–25 merchants, 5–8 shopper journeys) are internal hypotheses, not forecasts. | BLB §16; BJR §11–12 | MVP (process) |

## Conflict Log

Resolutions are the working decision until the founder says otherwise. Founder-owned ones are repeated in [DECISIONS.md](DECISIONS.md).

| ID | Conflict | Impact | Resolution |
|---|---|---|---|
| C-01 | CST §3 says "reuse the audited Zuhi Hijabs codebase"; PRD §1.3/§16, AGX §2/§9/§16 forbid reusing any existing project source. | Risk of importing client-specific code, data and unclear rights; wrong starting point. | **Build from scratch wins.** No Zuhi/DigiHub code, data or assets. CST's "reuse" language is read as "reuse our own new modules; do not rewrite needlessly". |
| C-02 | BLB §14 makes the first release connected-store first (Store Builder is a separate P1 workstream); PRD makes native store P0 (FR-ONB-02, phase 1). | Sequencing and what "MVP" means. | **Shared foundation first** (tenancy, auth, events, integrations, status, AI governance), then both paths advance. Both onboarding paths exist today; native commerce core (catalogue, cart, payment) follows the foundation and is gated by the payment decision. |
| C-03 | BLB §13.1 headline "Build, Automate & Grow Your Online Business." vs BRD §2 "Commerce, Connected." | Inconsistent public message. | **"Commerce, Connected." wins** (BRD is the brand authority). Implemented on the homepage. BLB headline is retired. |
| C-04 | BLB §6.5–6.6 event example (`event`, `store_id` in body, nested `order`) vs PRD §8.4 envelope (`event_name`, `schema_version`, server-resolved tenant/store, `subject`, `data`). | Contract ambiguity; client-supplied store id is a tenant-isolation risk. | **PRD envelope wins.** Implemented: body store/tenant ids are rejected; scope comes from the API key. BLB example is illustrative only. |
| C-05 | CST §2 and PRD §12.1 record a 1 GB RAM / 1 CPU / 29.3 GB baseline "to verify"; this build sandbox has about 16 GB RAM, 4 CPUs and 252 GB disk (measured 2026-12-13). | Wrong sizing if the sandbox is mistaken for production. | **Keep the 1 GB baseline as the design constraint** (scrypt about 16 MiB, DB pool max 5, in-process limiter). The sandbox is not the hosting plan; real hosting is undecided and must be measured (BL-PLT-09). |
| C-06 | Launch geography: BRD §1, §9 want a global, region-neutral brand; BJR is India-first; PRD references HSN, INR, Tamil voice and Indian privacy law; BLB examples use INR. | Drives currency, tax, payment, messaging and legal choices. | **Undecided (founder).** Code keeps geography configurable per store (16 countries/currencies listed; defaults not hard-coded in the core). Copy stays region-neutral. Tax/HSN and payment work is blocked on this. |
| C-07 | AGX §6 stages 1 and 4 assume an existing codebase to audit and "refactor" ("Commerce refactor", "convert reusable… components"). | Misleading for a greenfield repo. | **Greenfield wins.** The "audit" stage becomes an environment and spec audit (this docs set); no refactor of other projects. Other AGX gates (isolation tests before features, two synthetic tenants, hardening) still apply. |
| C-08 | Company skill default stack (Next.js + Supabase + Vercel) as given in the task brief vs CST (lowest recurring cost, verify hosting, no paid service without approval). Skill text itself was not re-read for this doc. | A default managed stack could create recurring cost and lock-in unapproved. | **Cost directive wins.** Code is Next.js + Postgres via Drizzle; PGlite locally; `DATABASE_URL` accepts Supabase or any Postgres. Hosting and any paid tier stay undecided and need approval (D-01). |
| C-09 | WooCommerce first (PRD §8.1, CST §4 P1) vs the custom REST API shipped first; BLB §14.1 includes custom API "tested with controlled demos" while CST lists the custom SDK/API as P2. | Order of connector work. | **Custom server API first** because it needs no third-party review and proves event intake; WooCommerce remains the first production connector. SDK stays Advanced. |
| C-10 | Priority scales differ: PRD P0–P3 (critical/core/advanced/later), CST P0–P3 (build now/useful MVP/after validation/proven scale), AGX P0–P3 (security/blockers/usability/enhancements). | Same label, different meaning. | Backlog uses one scale: **P0** release-blocking foundation or safety, **P1** core product, **P2** advanced/after validation. |
| C-11 | Roles: PRD §13 (Owner, Admin, Manager, Staff/Support, Analyst, Super Admin) vs UIN §10 (no Analyst). | Matrix scope. | **Superset.** Five tenant roles implemented (owner, admin, manager, staff, analyst); Super Admin is a separate, unbuilt interface. |
| C-12 | Integration states: BLB §5.3 lists 7, VSS §7 lists 9 incl. "revocation pending/unknown". | State enum and UI. | **VSS list wins** (9 states implemented). "Revocation pending/unknown" is not yet implemented (BL-INT-10). Disconnect today only revokes local API keys; external revocation does not exist yet because only the custom path is built. |
| C-13 | VSS §3 lists 14 generic statuses (Not started, Ready, Submitting, Expired…); persisted `operation_status` has 9. | Which states are stored vs UI-only. | Pre-persistence states (not started, ready, submitting) are **UI-only**; persisted job states are the 9 in the schema; "expired" and "disconnected" belong to their own entities (invites, integrations). |
| C-14 | Event catalogue: BLB §6.4 (10 events), BJR §8 (about 25), PRD DX list; code allows 12 incl. `test_event`, `search_performed`. | Producers cannot know the contract. | **Allow-list v1 = code list** (versioned via `schema_version`); extended events added with their modules. |
| C-15 | Plans/pricing: BLB §12 proposes four plan names; AII §2 puts plan names and prices out of scope; PRD lists plans as a pre-build decision. | Risk of inventing prices. | **No prices anywhere.** Plan names are a hypothesis only; limits are configuration. Founder decision D-07. |
| C-16 | Messaging MVP: BLB/CST want exactly one channel; PRD makes WhatsApp the headline channel (P1/P2) with provider approval pending; BLB allows WhatsApp or email. | Which adapter to build first. | **Undecided (founder).** Build the adapter interface first; first concrete adapter after provider cost and approval review (D-04). |
| C-17 | Secret handling: PRD §10 wants provider secrets encrypted at rest "using available secure secret management"; AII §11 allows environment variables; code stores only hashes of own API keys and has no external credentials yet. | Gap when external connectors ship. | Provider keys live in server environment/secret manager (never DB plaintext); external platform tokens need envelope encryption before WooCommerce/Shopify (BL-INT-05). |
| C-18 | Multi-tenant enforcement: BLB §10.3 suggests database constraints/policies where supported; code uses composite foreign keys plus mandatory service-layer filtering, no Postgres row-level security. | Defence in depth differs by host. | Composite FKs now; RLS is an optional extra layer if the host is Supabase (BL-TEN-05). |
| C-19 | Validation targets: BLB §16 vs BJR §11 give different interview counts. | Planning only. | Treated as separate internal hypotheses (merchants vs shoppers); neither is a forecast. |
| C-20 | Marketing pages: BRD §7 and BLB §13 describe a large site; UIN/VQ forbid dead links and unbuilt claims. | Scope creep. | Only the homepage exists; other pages ship when factual content exists (R-WEB-05). |
| C-21 | AI Intelligence spec describes a platform-managed AI gateway only (platform keys, platform cap); founder instruction 2026-12 says each merchant may use any AI provider with their own key. | Who pays, whose cap applies, where keys live. | **Both** (ADR-AST-03): the merchant's own key is used first; the platform-managed provider is the optional default; the built-in assistant is always the fallback. Merchant-key usage is metered but not charged or capped by the platform. |

## Addendum 2026-12-13: Unified operations (UBA)

The Unified Billing, Inventory, Audit and Mobile Operations specification promotes POS, invoices, unified inventory, audit exports and mobile-first daily operations to core scope, superseding R-ADV-04 for POS. Marketplace sales sync stays out of scope (manual listing register only). Gap map, phases and backlog rows: [UNIFIED_OPS.md](UNIFIED_OPS.md).
