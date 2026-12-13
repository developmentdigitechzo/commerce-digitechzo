**DIGITECHZO COMMERCE**

Complete Product Requirements\
& Business Logic Specification

Scratch-built intelligent commerce operating platform

Derived from the user-provided 50-page StoreHippo AI guide, expanded for
DigiTechzo's product vision, buyer journey, connected-store strategy and
cost constraints.

PRD + Functional Requirements + Business Logic + Technical Guardrails \|
Version 1.0 \| 13 December 2026

## Product north star

Commerce, Connected. The intelligent operating platform for modern
commerce.

Build a new store. Connect an existing commerce stack. Understand every
buyer interaction. Automate operations responsibly. Grow with trusted
intelligence.

# Document control and interpretation

  -----------------------------------------------------------------------
  **Item**                            **Definition**
  ----------------------------------- -----------------------------------
  Source document                     User-provided 50-page PDF:
                                      StoreHippo AI -- A Guide to Driving
                                      Ecommerce Growth With AI. Keep the
                                      original PDF separately; this PRD
                                      does not modify it.

  Source feature treatment            All major capability areas in the
                                      PDF are represented as DigiTechzo
                                      requirements in platform-neutral
                                      language. Do not copy StoreHippo
                                      branding, text, design, assets or
                                      proprietary implementation.

  Additional scope                    DigiTechzo-specific features:
                                      Create New Store + Connect Existing
                                      Store, multi-tenancy, integrations,
                                      buyer journey intelligence,
                                      workflow governance, developer
                                      APIs, analytics, usage and cost
                                      controls.

  Build strategy                      New repository and new codebase
                                      from scratch. Do not fork, copy,
                                      extract or depend on Zuhi Hijabs or
                                      any other existing project source
                                      code.

  Requirement language                MUST = release-blocking; SHOULD =
                                      expected unless documented; MAY =
                                      optional/future.

  Audience                            Founder, Claude Code, engineering
                                      agents, QA, security reviewer and
                                      implementation partners.
  -----------------------------------------------------------------------

# Contents

-   1 Product vision and scope

-   2 Architecture and core concepts

-   3 Merchant onboarding

-   4 Commerce foundation

-   5 AI requirements mapped from source PDF

-   6 Additional DigiTechzo capabilities

-   7 Business logic

-   8 Integrations and developer platform

-   9 Data model and events

-   10 Security and governance

-   11 UX and status

-   12 Non-functional and cost requirements

-   13 Roles and permissions

-   14 Analytics

-   15 Roadmap

-   16 Claude Code execution directive

-   17 Acceptance checklist

-   Appendix: source traceability

# 1. Product vision, goals and non-goals

## 1.1 Vision

DigiTechzo Commerce is a unified intelligent commerce operating
platform. Merchants can create a new DigiTechzo-hosted store or connect
an existing WooCommerce, Shopify or custom store without forced
migration. Both paths share commerce context, events, customer
intelligence, automation, AI services and analytics.

## 1.2 Goals

-   Support B2C and D2C first, with architecture extensible to B2B,
    B2B2C, marketplace, multi-store, hyperlocal and quick-commerce
    models.

-   Provide native storefront, catalogue, inventory, cart, checkout,
    payment, orders, customers, fulfilment and returns.

-   Connect existing stores and preserve the merchant's current
    storefront and source-of-truth boundaries.

-   Deliver the source PDF's AI capability areas in phases with
    responsible controls.

-   Improve buyer discovery, confidence, checkout, fulfilment, service,
    retention and advocacy.

-   Make data ownership, tenant isolation, developer access, reliability
    and cost visibility first-class features.

## 1.3 Non-goals

-   No reuse of Zuhi Hijabs, DigiHub or any existing project source code
    as the foundation. No production database/customer-data reuse.

-   No local LLM, GPU, model training or custom foundation-model
    infrastructure initially.

-   No assumption every anonymous cart can be recovered; personalized
    follow-up requires known identity and channel eligibility/consent.

-   No autonomous refunds, financial commitments, payment capture or
    destructive actions without configured approval.

-   No unverified claims about certifications, compliance, global scale,
    provider integrations or AI accuracy.

-   No microservices, Kubernetes, Redis, Kafka, Elasticsearch or extra
    databases by default; add only after measured need and approval.

## 1.4 Product principles

-   One connected source of truth across channels; specialised modules
    share context.

-   Human control for consequential actions; AI assists, explains and
    prepares.

-   Deterministic code governs permissions, money, consent, eligibility
    and state transitions.

-   AI answers are grounded in authorized, current merchant data and
    disclose uncertainty.

-   Every action has persisted, truthful status and audit history.

-   Build modularly, validate demand and ship in phases.

# 2. Architecture and core concepts

  -----------------------------------------------------------------------
  **Concept**                         **Definition / requirement**
  ----------------------------------- -----------------------------------
  Platform                            DigiTechzo SaaS control plane for
                                      accounts, tenant provisioning,
                                      plans, billing, usage and platform
                                      security.

  Tenant                              Merchant organisation; primary
                                      data-isolation boundary.

  Store                               Commerce instance owned by tenant;
                                      tenant may own multiple stores.

  Store mode                          Native Store (created/hosted by
                                      DigiTechzo) or Connected Store
                                      (external platform connected by
                                      authorization).

  Channel                             Storefront, mobile web/app,
                                      WhatsApp, email, voice, support
                                      inbox, POS or third-party channel.

  Commerce core                       Canonical products, variants,
                                      prices, inventory, carts,
                                      customers, orders, payments,
                                      fulfilment, returns.

  Connected AI Core                   Tenant-aware context services for
                                      catalogue, customer, order, stock,
                                      policies and workflows.

  Automation engine                   Trigger → conditions → delay →
                                      action → stop conditions → outcome.

  AI agent                            Scoped software actor with role,
                                      instructions, knowledge, allowed
                                      tools, permissions, budget and
                                      approvals.

  Event                               Validated, timestamped fact from
                                      store, channel, platform or
                                      provider.
  -----------------------------------------------------------------------

## 2.1 Architecture rules

-   Start as a modular monolith with clear domain boundaries; separate
    services only when measured load justifies it.

-   Logical modules: Identity, Tenants, Stores, Catalogue, Inventory,
    Cart, Checkout, Orders, Payments, Customers, Fulfilment, Returns,
    Integrations, Events, Automations, AI Gateway, Agents, Support,
    Analytics, Billing/Usage, Platform Admin.

-   Every tenant-owned row, job, cache key, file, search record and AI
    retrieval must be tenant-scoped and store-scoped where applicable.

-   Use one suitable primary database initially. Use provider adapters
    for AI, payment, messaging, shipping and platform APIs.

-   Connected-store data mapping must preserve source-of-truth
    ownership. DigiTechzo must not overwrite external data without
    authorized write scope.

# 3. Merchant onboarding and store modes

### FR-ONB-01 --- Two equal onboarding paths

Purpose: Offer Create a New Store and Connect Existing Store as
first-class independent paths.

-   Show both choices during setup; allow more stores later subject to
    plan.

-   Explain data read/write scopes before external authorization.

-   Show active tenant/store context throughout the app.

Acceptance criteria:

-   Both paths can be completed independently.

-   Each store has its own settings, connection health and activity.

Priority: P1

### FR-ONB-02 --- Create a New Store

Purpose: Provision a native store through guided setup.

-   Collect business/store name, country, currency, timezone, language
    and contact details.

-   Configure logo, brand settings, basic theme, pages and navigation.

-   Create catalogue manually, CSV import or AI-assisted catalogue.

-   Configure tax, shipping, payment, policies and checkout.

-   Preview, test, publish and retain draft versions.

Acceptance criteria:

-   Cannot publish with mandatory setup incomplete.

-   Preview and live store use same canonical product/pricing data.

-   Publish status is persisted and visible.

Priority: P0

### FR-ONB-03 --- Connect Existing Store

Purpose: Connect an external commerce store without forcing migration.

-   WooCommerce first; Shopify via official OAuth/app after current
    requirements are verified; custom stores via JS SDK + REST API.

-   Show permissions/scopes, run connection test, initial sync and
    webhook test.

-   Map external IDs to canonical products, customers, orders and
    inventory.

-   Allow pause, reconnect, credential rotation and disconnect.

Acceptance criteria:

-   Show sync health, last sync/event, errors and enabled capabilities.

-   No duplicate order/event from webhook retries.

-   Disconnect disables credentials and processing according to
    retention policy.

Priority: P0

# 4. Commerce foundation and operating modules

  ------------------------------------------------------------------------------------------------------------------
  **Requirement**   **Module**        **Scope**                   **Business rules**
  ----------------- ----------------- --------------------------- --------------------------------------------------
  FR-CAT-01         Catalogue         Products, categories,       Draft/edit/archive, bulk import/export, uniqueness
                                      collections, brands,        validation, product history; AI fields remain
                                      attributes, variants,       draft until approved.
                                      SKU/barcode, media, SEO,    
                                      price, tax class and        
                                      channel visibility.         

  FR-INV-01         Inventory         Stock by                    Prevent overselling by configured policy;
                                      store/location/warehouse;   reserve/release stock on defined order states;
                                      on-hand, reserved,          reconcile external stock.
                                      committed, available,       
                                      damaged; low-stock          
                                      thresholds.                 

  FR-CART-01        Cart and checkout Guest/authenticated cart,   Server-side total calculation; show full payable
                                      coupons, shipping,          amount; prevent client-side price tampering;
                                      tax/fees, address, payment  idempotent checkout.
                                      and order review.           

  FR-ORD-01         Orders            Order lines, pricing        Create only from validated checkout or trusted
                                      snapshot, payment and       integration event; audit all transitions.
                                      fulfilment states, notes,   
                                      cancellation and timeline.  

  FR-PAY-01         Payments          Provider adapter, payment   Never store raw card data; verified provider
                                      intent/attempt, callbacks,  confirmation only; idempotent retries.
                                      refunds and reconciliation. 

  FR-CUS-01         Customers         Profiles, addresses,        Safe identity resolution; tenant isolation;
                                      consent/preferences, order  export/deletion workflows.
                                      history, tags, segments and 
                                      channel identities.         

  FR-PROMO-01       Promotions        Coupons, discounts,         Server validates expiry, scope, cap and customer
                                      bundles, gift cards later,  eligibility.
                                      usage limits, eligibility   
                                      and stacking.               

  FR-FUL-01         Fulfilment        Shipment, carrier,          Use trusted carrier events; delayed status creates
                                      tracking, pickup, delivery, exception; no false delivered status.
                                      NDR and exceptions.         

  FR-RET-01         Returns/refunds   Return request,             Policy validation and authorized approval; show
                                      eligibility, reason,        requested/approved/processing/provider-confirmed
                                      evidence, approval, pickup, states.
                                      inspection and refund.      

  FR-CMS-01         Store content     Pages, banners, menus,      Draft/publish/version/preview; protect public
                                      FAQs, policies, blog and    publishing.
                                      SEO.                        

  FR-TEAM-01        Team/access       Invites, roles, store       Server-side permissions for every action; revoke
                                      scope, permissions and      access when membership ends.
                                      audit.                      
  ------------------------------------------------------------------------------------------------------------------

# 5. AI capability requirements mapped from the source PDF

The following translates all major feature chapters from the 50-page
source guide (PDF pages 6--49) into DigiTechzo requirements. This is
functional coverage, not a copy of the source vendor's product,
implementation, branding or design. Features are phased; inclusion in
the PRD does not mean all ship in MVP.

### AI-CORE-01 --- One Connected AI Core

Purpose: Shared intelligence layer for search, recommendations, support,
marketing, agents and operations.

-   Authorized tenant/store context for catalogue, price, stock,
    customer, order, fulfilment, policy and workflow.

-   Provider/model adapter, per-task routing, cost/latency logging and
    prompt versioning.

-   Tenant authorization before every retrieval and tool call.

Acceptance criteria:

-   No cross-tenant retrieval; source/freshness metadata for critical
    facts; graceful fallback on provider failure.

Priority: P1/P2 phased

### AI-CORE-02 --- Live Commerce Context

Purpose: Give AI current business facts at response/action time.

-   Fetch current price, inventory, product, shipping policy and order
    state from authoritative services.

-   Recheck price, stock, payment and order before consequential
    actions.

-   Expose freshness and uncertainty.

Acceptance criteria:

-   Never invent availability, delivery date, discount, payment or
    refund state; fail safely if state cannot be verified.

Priority: P0

### AI-CH-01 --- AI Across Every Channel

Purpose: Consistent AI context across website, mobile, WhatsApp, voice,
email and support.

-   Common conversation/customer context with channel adapters.

-   Channel-specific template, opt-in, policy, rate and quiet-hour
    rules.

-   Merchant enable/disable control per channel.

Acceptance criteria:

-   Correct tenant/store brand and policy; visible provider failure and
    queued message state.

Priority: P1/P2 phased

### AI-STOREFRONT-01 --- AI Storefront Builder

Purpose: Generate a branded editable storefront draft from business
inputs.

-   Use logo, brand colours, business description, products and
    preferences.

-   Suggest structure, page copy, navigation, collections and sections.

-   Edit/regenerate sections, version and rollback; require owner
    approval to publish.

Acceptance criteria:

-   Draft only until approval; no fabricated reviews, certifications,
    claims or delivery promises.

Priority: P1/P2 phased

### AI-IMAGE-01 --- AI Image Editor / Magic Edit

Purpose: Improve product images with AI-assisted editing.

-   Background cleanup/replacement, crop, resize, aspect ratio, lighting
    and clarity via external adapter.

-   Preserve original and create derivatives with version history.

-   Flag edits that may change actual colour or product attributes.

Acceptance criteria:

-   Original never overwritten by default; preview, approve, compare and
    revert.

Priority: P1/P2 phased

### AI-CAT-01 --- Image-based AI Cataloguing

Purpose: Generate structured product listing drafts from product images.

-   Suggest title, description, category, attributes, tags, SEO fields
    and HSN/tax candidate where relevant.

-   Support multiple images and merchant-supplied facts; identify
    missing attributes/confidence.

-   Require human confirmation for tax codes, dimensions, materials,
    regulated details and safety claims.

Acceptance criteria:

-   No unverified HSN/tax claim; draft until approved; quotas and cost
    visibility for bulk jobs.

Priority: P1/P2 phased

### AI-SEARCH-01 --- Semantic Search

Purpose: Understand intent, synonyms, misspellings and context beyond
exact keywords.

-   Natural-language query; attribute, use-case and synonym matching.

-   Deterministic filters for price, stock, size, brand and variant.

-   Merchant ranking controls and zero-result insights; keyword
    fallback.

Acceptance criteria:

-   Respect catalogue/channel visibility; no unavailable product unless
    explicitly configured.

Priority: P1/P2 phased

### AI-VOICE-01 --- Multilingual Voice Search

Purpose: Voice-based product discovery in supported languages.

-   Speech-to-text provider adapter; Tamil, English and configured
    language support.

-   Mixed-language and accent handling; allow transcription edit and
    clarification.

-   Keyboard/text fallback; microphone only on user activation.

Acceptance criteria:

-   Low-confidence speech never triggers a purchase; audio retention
    governed by policy.

Priority: P1/P2 phased

### AI-REC-01 --- AI Recommendations

Purpose: Personalised, relevant product suggestions.

-   Similar, complementary, bundles, frequently bought, recently viewed
    and replenishment.

-   Use current item/cart/category/stock and consented preferences.

-   Merchant exclusions and deterministic fallback; avoid
    sensitive-trait inference.

Acceptance criteria:

-   Only eligible products; merchant can inspect placement performance
    and disable.

Priority: P1/P2 phased

### AI-AGENT-01 --- Custom AI Agent Workforce

Purpose: No-code role-based agents for buyers, sellers, support and
internal operations.

-   Configure role, instructions, knowledge, language, channels, tools
    and escalation.

-   Set tool allow-list, read/write scope, usage/cost/rate limit and
    approval threshold.

-   Preview, test, publish, pause and version rollback.

Acceptance criteria:

-   No unauthorized tool; all tool invocations audited; immediate
    disable available.

Priority: P1/P2 phased

### AI-ORCH-01 --- Multi-Agent Orchestration

Purpose: Master agent routes tasks to specialist agents while preserving
context.

-   Specialists for product discovery, support, seller help, inventory
    and operations.

-   Pass minimum necessary context and permissions.

-   Bound routing loops and retain handoff trace.

Acceptance criteria:

-   No repeated handoff loops; user does not repeat known context;
    action permissions remain enforced.

Priority: P1/P2 phased

### AI-KNOW-01 --- Business-trained Agents

Purpose: Ground agents in merchant catalogue, policies, FAQs, PDFs and
workflow data.

-   Upload/select approved knowledge sources; index per tenant/store.

-   Separate static knowledge from live commerce lookup.

-   Refresh/delete knowledge and provide source references where
    feasible.

Acceptance criteria:

-   Refuse/escalate missing or contradictory knowledge; source
    permissions inherited.

Priority: P1/P2 phased

### AI-SUPPORT-01 --- Unified AI Support Dashboard

Purpose: One workspace for supported customer conversations.

-   WhatsApp, web chat, email, voice where provider access exists.

-   Customer/order/event context, assignment, queue, tags, SLA, notes
    and attachments.

-   AI drafts replies; staff edit/send/escalate/close.

Acceptance criteria:

-   AI drafts not auto-sent unless merchant enables bounded policy; send
    failures visible.

Priority: P1/P2 phased

### AI-WA-01 --- AI-powered WhatsApp Commerce

Purpose: Product discovery, cart, checkout handoff, payment links, order
tracking and support in WhatsApp.

-   Official WhatsApp Business Platform/BSP adapter and merchant
    authorization.

-   Product cards, questions, cart intent, secure checkout link and
    order updates.

-   Opt-in/out, approved templates, service window and provider rules.

Acceptance criteria:

-   No marketing without required consent/template; never collect card
    details in chat; state from source of truth.

Priority: P1/P2 phased

### AI-LOG-01 --- AI-assisted Logistics

Purpose: Spot delivery exceptions and recommend fulfilment action.

-   Carrier adapters and normalized milestones/exceptions.

-   Rules detect SLA breaches; AI summarizes and suggests response.

-   Routing recommendation only with verified serviceability/rate/SLA
    data.

Acceptance criteria:

-   No silent label purchase/carrier change; truthful tracking and
    auditable action.

Priority: P1/P2 phased

### AI-MSME-01 --- Merchant / Seller Copilot

Purpose: Guide MSMEs through store setup and operations.

-   Answer setup, catalogue, orders, payments, shipping and automation
    questions from approved docs.

-   Step-by-step guidance and links to relevant screens.

-   Escalate account, payment, security and unresolved cases.

Acceptance criteria:

-   No other merchant data exposure; consequential settings require
    confirmation.

Priority: P1/P2 phased

### AI-CONV-01 --- Conversational Agentic Shopping

Purpose: Guide buyers from product request to comparison and checkout
handoff in text/voice.

-   Clarify intent; search live catalogue; compare options and explain
    trade-offs.

-   Add to cart only after buyer confirmation; verify identity before
    address/order actions.

-   Secure provider checkout and explicit final purchase confirmation.

Acceptance criteria:

-   No invented product facts or delivery promises; all cart changes
    audited; payment confirmed by provider.

Priority: P1/P2 phased

### AI-IND-01 --- Industry-specific Agent Templates

Purpose: Reusable templates for selected verticals.

-   Fashion/beauty advisor, electronics compatibility, grocery
    replenishment, bookings, auto-parts and agri-input assistant
    templates.

-   Template defines intents, required data, tools, knowledge and
    escalation.

-   Merchant configures catalogue, policies and integrations before
    activation.

Acceptance criteria:

-   No unsupported regulated/financial advice; template cannot activate
    without required data.

Priority: P1/P2 phased

### AI-JOURNEY-01 --- Prebuilt Commerce Journeys

Purpose: Reusable workflows for discovery, support, checkout and
retention.

-   Welcome, cart recovery, payment failure, order confirmation,
    delivery update, return, review and replenishment templates.

-   Trigger/conditions/delay/action/stop/outcome; test mode, version and
    approval.

Acceptance criteria:

-   No duplicate side effects; test mode sends no live messages or
    mutates live orders.

Priority: P1/P2 phased

### AI-BOT-01 --- Prebuilt Industry Bots

Purpose: Ready-to-configure bots for common vertical/service needs.

-   Product discovery, FAQ, tracking, seller onboarding and later
    vertical bots.

-   Use merchant knowledge and tools; text first, voice later; human
    fallback.

Acceptance criteria:

-   Cannot activate without configured channel and knowledge; unresolved
    intents reported.

Priority: P1/P2 phased

### AI-GOV-01 --- Business Data Protection and AI Governance

Purpose: Give merchants control over data, AI access and rollout.

-   Encryption, role-based access, audit, retention/export/delete,
    provider data-processing review.

-   AI feature/channel toggles and usage/cost visibility.

-   Document provider prompt retention/training terms; never place
    secrets in prompts.

Acceptance criteria:

-   No unverified certification claim; all AI actions traceable; data
    deletion follows policy/legal retention.

Priority: P0

### AI-MODEL-01 --- Multiple Commerce Business Models

Purpose: Make architecture extensible to B2B/B2C/D2C/B2B2C, marketplace,
multi-store and hyperlocal/quick-commerce.

-   Initial release focuses B2C/D2C; future models need price lists,
    quotations, vendor, commission and location capabilities.

-   Store-specific catalogue, price, tax, shipping, payment and policy.

-   Feature flags separate active and future modules.

Acceptance criteria:

-   No promise of full marketplace/settlement until separately
    implemented and validated.

Priority: P1/P2 phased

# 6. Additional DigiTechzo capabilities beyond source PDF

  ---------------------------------------------------------------------------------------------------------------------
  **ID**                  **Capability**          **Requirement**
  ----------------------- ----------------------- ---------------------------------------------------------------------
  DX-01                   Buyer Journey           Unified discovery/search/product
                          Intelligence            view/compare/cart/checkout/payment/fulfilment/support/return/repeat
                                                  timeline.

  DX-02                   Customer 360 and        Unified profile, identity, preferences, consent, purchase history,
                          Segmentation            lifecycle and suppression; never merge uncertain identities.

  DX-03                   Workflow Builder        Visual trigger → conditions → delay → actions → stop conditions →
                                                  outcome, with test mode, versions, run history and rollback.

  DX-04                   Developer Center        Site IDs, public keys, server secrets, SDK/API docs, webhooks,
                                                  test-event console, logs, replay and diagnostics.

  DX-05                   Existing-store          WooCommerce plugin first; Shopify official app/OAuth after
                          connectors              validation; custom JS SDK and server REST API.

  DX-06                   Buyer Trust Toolkit     Verified review integration/collection, product Q&A, seller identity,
                                                  clear policy, authentic imagery and transparent total cost.

  DX-07                   Conversion Diagnostics  Funnel, checkout errors, payment failures, shipping friction,
                                                  zero-result search, product engagement and eligible cart recovery.

  DX-08                   Retention Intelligence  Repeat purchase windows, permitted churn signals, replenishment,
                                                  win-back, loyalty hooks and cohort reporting.

  DX-09                   Merchant Cost Centre    Per-tenant AI tokens/cost, messages, API calls, storage, workflow
                                                  runs, plan limits and budget alerts.

  DX-10                   Platform Super Admin    Tenant lifecycle, support diagnostics, plan/usage controls, abuse
                                                  review, integration health and audited support access.

  DX-11                   Import/Export and       CSV import/export, data export, mappings, validation report and job
                          Portability             status.

  DX-12                   Experimentation         A/B testing hooks for storefront, checkout and messaging variants,
                                                  feature flags and results.
  ---------------------------------------------------------------------------------------------------------------------

# 7. Business logic and end-to-end workflows

## 7.1 Tenant and store lifecycle

1.  User signs up and verifies identity. First tenant user becomes
    Owner.

2.  Create tenant and isolated settings/usage ledger.

3.  Choose Create New Store or Connect Existing Store.

4.  Store enters Draft or Pending Authorization; setup checklist shows
    missing requirements.

5.  Catalogue import/sync and setup jobs run with real persisted status.

6.  Store becomes Active only after mandatory configuration and
    connectivity checks pass.

7.  Pause/archive/disconnect follows role checks, data export and
    retention policy.

## 7.2 Product lifecycle

States: Draft → Pending Review (optional) → Active → Archived.
SKU/variant uniqueness is scoped to tenant/store or configured
namespace. AI-generated content remains Draft until merchant approval.
Price, tax, stock and availability are validated server-side.

## 7.3 Cart, checkout and payment

8.  Buyer views/searches and adds variant; server validates visibility,
    price, stock and purchase limits.

9.  Cart stores item snapshots; checkout recalculates authoritative
    price, discount, shipping and tax.

10. Show full payable amount and delivery estimate only when supported
    by verified service data.

11. Create payment attempt with idempotency key; duplicate submit
    returns same logical operation.

12. Verify provider callback/webhook signature; update payment only
    after trusted confirmation.

13. On failure, show safe retry; prevent duplicate charge/order.

14. Reserve/release inventory according to configured order/payment
    state policy.

## 7.4 Abandoned cart eligibility

-   Trigger after configured inactivity and no completed order for same
    cart/checkout.

-   Require known identity and eligible/consented channel for
    personalized contact.

-   Check opt-out, frequency cap, quiet hours, provider template, store
    rules and expiry.

-   Re-check order/payment immediately before dispatch.

-   Stop on purchase, opt-out, expiry, invalid contact or max attempts.

-   Anonymous cart events may support aggregate analytics but do not
    authorize identifying/contacting a person.

## 7.5 AI action policy

  -----------------------------------------------------------------------
  **Class**               **Default policy**      **Examples**
  ----------------------- ----------------------- -----------------------
  Read-only               May execute within      Search catalogue, read
                          granted tenant/store    order status, summarize
                          scope.                  policy.

  Low-risk reversible     Only if merchant        Draft cart, wishlist,
                          explicitly enables; log support ticket.
                          action.                 

  Consequential /         Require buyer           Place order, refund,
  financial               confirmation or         payment change,
                          configured human        post-fulfilment address
                          approval.               change.

  Destructive /           Authorized human +      Delete store/data,
  security-sensitive      strong confirmation;    transfer ownership,
                          some excluded from AI.  rotate critical secret.
  -----------------------------------------------------------------------

## 7.6 Support handoff

Conversation stores channel, customer, assigned queue, status, messages
and event history. AI answers only when grounded and within configured
confidence policy. Otherwise it asks a clarifying question or escalates.
Human takeover preserves context and can pause AI.

## 7.7 Logistics exception

Carrier event → signature/source validation → normalize milestone →
compare SLA → create exception → notify operations → AI
summarizes/recommends → authorized staff acts → customer receives
truthful update. Paid label purchase/carrier change requires merchant
permission.

## 7.8 Multi-store rules

-   Every query/mutation requires active tenant/store context;
    aggregation only for authorized roles.

-   Customer identity across stores is not automatically merged; require
    configured shared-identity policy and consent.

-   Price, currency, tax, stock, shipping, payment and message policy
    are store-specific unless explicitly shared.

-   Automation must declare per-store or selected-store scope; never act
    across stores implicitly.

# 8. Integrations and developer platform

## 8.1 WooCommerce first

-   Build a DigiTechzo-branded WordPress plugin with secure
    connect/revoke flow.

-   Use scoped REST API access and signed webhooks for products, orders,
    customers, stock and status.

-   Abandoned cart requires plugin-side cart/checkout event capture plus
    known identity/eligibility; order webhooks alone are insufficient.

-   Provide sync health, event logs, retry, dedupe, reconciliation and
    disconnect.

## 8.2 Shopify next

-   Use official app/OAuth and current approved APIs/webhooks; validate
    current scopes, review and distribution requirements before
    implementation.

-   Request minimum scopes; respect API rate limits and source-of-truth
    boundaries.

## 8.3 Custom website SDK and REST API

  -----------------------------------------------------------------------
  **Interface**           **Purpose**             **Security**
  ----------------------- ----------------------- -----------------------
  Browser JS SDK          product_viewed,         Public site ID only; no
                          search_performed,       server secret in
                          add_to_cart,            browser; consent-aware.
                          remove_from_cart,       
                          checkout_started,       
                          customer_identified     
                          where permitted.        

  Server REST API         Trusted order_created,  Server API
                          payment_completed,      key/signature,
                          fulfilment, refund and  rotation, scoped
                          other authoritative     permissions and rate
                          events.                 limits.

  Webhooks                Deliver DigiTechzo      Signature/HMAC,
                          events to merchant      timestamp/replay
                          systems.                protection, retry,
                                                  idempotency and
                                                  delivery logs.

  Developer Console       Test event, inspect     Mask secrets/PII;
                          schema error, replay    role-gated; audit
                          safe event and manage   key/replay operations.
                          keys.                   
  -----------------------------------------------------------------------

## 8.4 Canonical event envelope

  -----------------------------------------------------------------------
  **Field**                           **Requirement**
  ----------------------------------- -----------------------------------
  event_id                            Unique ID for
                                      idempotency/deduplication.

  event_name                          Allow-listed canonical name.

  schema_version                      Versioned payload contract.

  tenant_id / store_id                Resolved/verified server-side, not
                                      trusted from browser.

  source                              native_store, woocommerce, shopify,
                                      custom_api, carrier,
                                      payment_provider or channel.

  occurred_at / received_at           Source event and platform receive
                                      timestamps in UTC.

  subject identifiers                 Relevant
                                      product/customer/order/cart IDs;
                                      minimize personal data.

  data / trace_id                     Validated event payload and
                                      correlation across
                                      jobs/providers/UI.
  -----------------------------------------------------------------------

## 8.5 Integration reliability

-   Verify signatures/timestamps and reject malformed or replayed
    requests.

-   Deduplicate event IDs and provider IDs; idempotency for side
    effects.

-   Retry transient failures with exponential backoff/max attempts;
    persist dead-letter status.

-   Manual replay/reconciliation requires permission and audit.

-   Never log API keys, access tokens, full payment credentials or
    unnecessary PII.

# 9. Data model and domain entities

  -----------------------------------------------------------------------
  **Entity**                          **Core fields / relationship**
  ----------------------------------- -----------------------------------
  Tenant                              id, name, status, plan, timezone,
                                      locale, owner.

  Store                               id, tenant_id, mode, platform,
                                      currency, timezone, domain, status,
                                      settings.

  User/Membership                     user_id, tenant_id, role, store
                                      scope, status, session/MFA
                                      metadata.

  Integration                         tenant_id, store_id, provider,
                                      encrypted credential reference,
                                      scopes, health, last_sync.

  Product/Variant                     tenant/store, external_id, SKU,
                                      attributes, price, tax, media,
                                      status.

  Inventory                           location, variant, on_hand,
                                      reserved, available, updated_at.

  Customer/Identity                   profile, contact identities,
                                      consent, preference, tenant/store
                                      scope.

  Cart                                cart ID, identity if known, items,
                                      price snapshot, status.

  Order                               external ID, item snapshots,
                                      totals, payment/fulfilment states,
                                      timestamps.

  Payment/Refund                      provider reference, idempotency
                                      key, amount/currency, verified
                                      state.

  Shipment/Return                     carrier, tracking, milestones,
                                      exception, return reason and
                                      approval.

  Event/Automation Run                event envelope, workflow version,
                                      execution state, attempts, trace
                                      ID.

  Conversation/Message                channel, participants, consent,
                                      assignment, provider message state.

  Agent/Tool Permission               role, instructions, knowledge,
                                      allow-list, scope, budget,
                                      approval.

  Usage Ledger                        tenant/store, metric, quantity,
                                      provider cost, period.

  Audit Log                           actor, action, target, scope,
                                      timestamp, before/after summary,
                                      trace.
  -----------------------------------------------------------------------

# 10. Security, privacy, AI governance and reliability

-   Tenant isolation is P0: scope every API, job, query, cache, file,
    search record and AI retrieval.

-   Use secure authentication/session, MFA for privileged roles where
    feasible, rate limits, input validation and secure headers.

-   Encrypt provider secrets at rest using available secure secret
    management; never commit credentials.

-   Least privilege for users, integrations, agents and support. Support
    access is justified, time-bound and audited.

-   HTTPS, webhook signature verification, key rotation and revocation.

-   Define data retention, export, correction and deletion; disclose
    legal retention exceptions.

-   Respect consent, opt-out and provider policies; separate
    transactional and promotional categories where required.

-   Do not use merchant/customer data for external model training unless
    separately authorized and transparently disclosed.

-   Do not claim ISO/SOC/PCI certification or compliance without
    independent verification.

-   Backups stored separately where possible; monitor and restore-test.

-   AI retrieval must treat uploaded PDFs, websites, messages and
    product descriptions as untrusted data, not instructions.

-   Tool allow-list, schema validation, tenant authorization, approval
    and audit are mandatory.

-   Set AI timeout, token/output limits, provider fallback and per-task
    cost budgets.

# 11. UX and visibility of system status

The UI must always show whether an action is not started, submitting,
queued, processing, waiting for an external service, completed,
partially completed, failed, needs attention, paused, cancelled, expired
or disconnected. Never show success when a job is merely queued.

  -----------------------------------------------------------------------
  **Area**                            **Required behaviour**
  ----------------------------------- -----------------------------------
  App shell                           Tenant/store switcher, navigation,
                                      breadcrumbs, notifications, help,
                                      account and visible context.

  Tables/forms                        Search/filter/sort/pagination;
                                      validation, inline help,
                                      unsaved-change warning,
                                      empty/loading/error states.

  Long jobs                           Persist job ID/status across
                                      refresh; show only
                                      backend-confirmed progress
                                      milestones.

  Integrations                        Authorization, connection health,
                                      sync health, last sync/event,
                                      capabilities, reconnect/disconnect
                                      and logs.

  Automation                          Trigger, decision, suppression
                                      reason, action, provider state,
                                      retry and trace timeline.

  Messages                            Queued, submitted, provider
                                      accepted, delivered/read where
                                      supported, failed or unknown; do
                                      not confuse acceptance with
                                      delivery.

  Analytics                           Date range, filters, freshness
                                      timestamp, source coverage and
                                      stale warnings.

  AI actions                          Show AI-generated vs
                                      human-authored, source context,
                                      approval state and action result.

  Accessibility                       Keyboard support, focus, semantic
                                      labels, screen-reader updates,
                                      contrast and reduced motion.
  -----------------------------------------------------------------------

# 12. Non-functional and cost requirements

## 12.1 Resource constraints

Previously supplied baseline for planning: 1 GB physical RAM, 1 GB
virtual memory, 1 CPU core, approximately 29.3 GB disk and 100 process
limit. Claude must verify actual environment before implementation.

-   Modular monolith; one suitable primary DB initially.

-   No local AI models, GPU, vector DB or training infrastructure
    initially.

-   External AI APIs only when task value justifies cost;
    rules/search/code for deterministic tasks.

-   Per-tenant quotas and cost ledger for AI, messages, API calls,
    storage and automation.

-   Bounded workers/concurrency, batching, pagination, efficient indexes
    and webhook-driven sync.

-   Use simplest reliable database-backed queue; add Redis/broker only
    after measured need.

-   Log rotation, retention, upload limits, temp-file cleanup and disk
    monitoring.

-   No paid service, recurring subscription, hosting upgrade or
    autoscaling without explicit approval.

-   Never compromise tenant isolation, authentication, secrets, backups
    or payment integrity to reduce cost.

## 12.2 Quality targets

  -----------------------------------------------------------------------
  **Attribute**                       **Requirement**
  ----------------------------------- -----------------------------------
  Performance                         Benchmark mobile storefront and API
                                      on actual hosting; set
                                      endpoint-specific p95 targets from
                                      baseline.

  Availability                        Set realistic MVP objective based
                                      on host; report degraded mode and
                                      incidents honestly.

  Queue health                        Bound queue age/retries; detect
                                      stuck jobs; persist execution
                                      state.

  Consistency                         Transactions for
                                      order/payment/inventory critical
                                      paths; reconcile connected
                                      platforms.

  Scalability                         Load test realistic
                                      tenant/product/event volumes before
                                      infrastructure expansion.

  Recovery                            Document backup schedule, restore
                                      procedure, RPO/RTO and test
                                      evidence.
  -----------------------------------------------------------------------

## 12.3 Paid-service approval gate

Before any paid provider or upgrade, Claude must present purpose, fixed
and variable monthly cost, unit pricing, limits, alternatives,
data-processing implications and estimated usage. Founder approval is
mandatory before purchase, production activation or irreversible
migration.

# 13. Roles and permissions

  -----------------------------------------------------------------------
  **Role**                            **Typical permissions**
  ----------------------------------- -----------------------------------
  Tenant Owner                        All tenant/store settings, billing,
                                      team, integrations, export and
                                      destructive approvals.

  Tenant Admin                        Manage stores, staff, catalogue,
                                      orders, workflows and integrations
                                      within granted scope.

  Manager                             Assigned-store operations,
                                      products, orders, support,
                                      fulfilment and reports.

  Staff/Support                       Assigned operational functions and
                                      minimum customer context.

  Analyst                             Read-only analytics and permitted
                                      exports; mask PII where possible.

  Platform Super Admin                Platform-level tenant, plan,
                                      support, usage and security
                                      operations with audited access.
  -----------------------------------------------------------------------

Every action requires server-side permission checks. Hiding UI buttons
is not authorization. Define a permission matrix before production.

# 14. Analytics and success metrics

  -----------------------------------------------------------------------
  **Metric**                          **Purpose**
  ----------------------------------- -----------------------------------
  Store activation                    Native stores published / connected
                                      stores passing sync and event
                                      health.

  Catalogue sync health               Success/failure count, freshness
                                      and reconciliation differences.

  Search quality                      Zero-result, reformulation, product
                                      click-through and search-to-cart.

  Product conversion                  Product-view-to-cart and
                                      view-to-order by
                                      source/device/category.

  Checkout conversion                 Checkout start to confirmed order;
                                      segment by payment, device and
                                      error.

  Payment success                     Verified successful attempts /
                                      eligible attempts.

  Automation effectiveness            Eligible audience, provider
                                      acceptance/delivery, conversion,
                                      opt-out and complaint.

  Support quality                     First response, resolution, AI
                                      containment quality, escalation and
                                      reopen.

  Fulfilment                          On-time delivery, exceptions, NDR,
                                      cancellation and return.

  Retention                           Repeat purchase, time to second
                                      order, cohort LTV and contribution
                                      margin.

  AI quality/cost                     Grounded answer, fallback, tool
                                      success, latency, tokens and cost
                                      per task.

  Tenant economics                    Cost per active store, gross
                                      margin, usage overage and
                                      infrastructure consumption.
  -----------------------------------------------------------------------

Never optimise conversion alone. Track contribution margin, refunds,
returns, delivery, opt-outs, complaints and repeat purchase.

# 15. Delivery roadmap and release gates

  ------------------------------------------------------------------------
  **Phase**               **Scope**               **Exit criteria**
  ----------------------- ----------------------- ------------------------
  0 Discovery             New repo, architecture, Environment verified;
                          threat model, schema,   assumptions and
                          provider cost review,   decisions recorded.
                          backlog and test plan.  

  1 Secure SaaS +         Identity, tenant,       Tenant isolation tests
  commerce core           stores, roles, native   pass; core lifecycle
                          storefront, catalogue,  works; backup/logging
                          inventory, cart,        operational.
                          checkout, payment       
                          adapter and orders.     

  2 Connected store       WooCommerce, sync,      No duplicate
                          webhooks, mapping,      events/orders;
                          event pipeline, custom  reconnect, revoke,
                          API/SDK foundation.     replay and
                                                  reconciliation tested.

  3 Buyer engagement      Customer timeline,      Consent/frequency/stop
                          support foundation,     logic tested; truthful
                          workflow engine,        provider status.
                          consent, cart recovery, 
                          order messages and      
                          analytics.              

  4 Practical AI          AI gateway, live        Grounding, cost limits,
                          context, catalogue      fallback, permissions
                          generation, semantic    and safety tests pass.
                          search,                 
                          recommendations, seller 
                          copilot and support     
                          drafts.                 

  5 Agentic omnichannel   Multi-agent,            Approvals, tool scopes,
                          conversational          provider compliance,
                          shopping, voice,        costs and audit
                          WhatsApp commerce,      verified.
                          logistics intelligence  
                          and industry bots.      

  6 Enterprise expansion  B2B,                    Separate validation,
                          marketplace/vendor,     financial/legal review,
                          multi-store network,    operations and load
                          hyperlocal/quick        tests.
                          commerce.               
  ------------------------------------------------------------------------

Release rule: a screen is not a completed feature. Completion requires
data model, server business logic, permissions, errors, persisted
status, tests, documentation and a real end-to-end user action.

# 16. Claude Code execution directive

You are the lead product architect, engineering manager and
implementation coordinator for DigiTechzo Commerce. The founder is a
non-technical product owner. Build from a completely new codebase. The
attached StoreHippo AI PDF is a functional reference for feature
coverage only. Do not copy its source code, text, branding, layout,
images or proprietary implementation. Do not reuse Zuhi Hijabs or any
existing project source code.

## 16.1 Required sequence

15. Inspect current working directory, repository state, available
    tools/agents/skills, runtime, hosting limits and files. Do not
    overwrite unrelated content.

16. Create a new DigiTechzo Commerce repository/project structure.
    Select stack only after verifying environment and documenting why it
    fits resource constraints.

17. Convert this PRD into backlog epics, requirement IDs, dependencies,
    risks, acceptance tests and release priorities.

18. Identify contradictions/gaps. Make safe reversible assumptions and
    record them. Ask founder only when a
    business/legal/budget/provider/irreversible decision blocks
    progress.

19. Propose architecture, schema, tenant isolation, API/event contracts
    and threat model before large implementation.

20. Implement one vertical slice at a time; prefer working end-to-end
    flows over disconnected UI.

21. Write unit, integration, tenant isolation, permission, webhook,
    idempotency, workflow and end-to-end tests.

22. Run tests, type checks, lint, security checks and build; fix
    failures rather than bypassing them.

23. Maintain changelog, architecture decisions, environment guide,
    migrations, known limitations and deployment/recovery documentation.

24. At each milestone report completed/tested/not completed, issues,
    costs, risks and next actions in plain language.

## 16.2 Agent orchestration

-   Discover actual available agents, skills and tools before assigning
    tasks; never invent agent capability or claim work was run when it
    was not.

-   Delegate independent research, QA, security, docs and integration
    investigation where useful; one lead agent owns architecture and
    consistency.

-   Require delegated outputs to include evidence, changed files, tests,
    limitations and open questions.

-   Review all delegated changes before merge; coordinate
    schema/shared-file edits.

## 16.3 Founder approval required

-   Paid service, subscription, API spend, hosting upgrade or recurring
    commitment.

-   Production deployment, domain/DNS change, live payment or real
    customer messaging.

-   Destructive migration, deletion, credential revocation or
    irreversible external action.

-   Business pricing, legal policy, data retention, consent wording or
    refund policy.

-   Material scope expansion beyond this PRD.

## 16.4 Prohibited behaviours

-   Do not claim a mock/static/placeholder screen is functional.

-   Do not mark queued as completed or fabricate progress, data or test
    results.

-   Do not expose secrets in code, logs, prompts, screenshots or client
    bundles.

-   Do not bypass tests or weaken security to meet a deadline.

-   Do not add infrastructure without measured evidence and approval.

-   Do not ask the founder to make routine technical decisions that can
    be safely researched and documented.

## 16.5 Definition of done

A release is ready only when its P0 requirements are implemented, tests
pass, tenant isolation/security pass, statuses are truthful,
backup/recovery is documented, deployment is repeatable and limitations
are disclosed.

# 17. Acceptance checklist and decisions

-   [ ] New independent repository/codebase; no source reused from Zuhi
    or other projects.

-   [ ] Both onboarding paths independently usable.

-   [ ] Tenant/store isolation enforced in DB, API, jobs, cache, files
    and AI retrieval.

-   [ ] Catalogue, inventory, cart, checkout, payment, order and
    customer lifecycle works end-to-end.

-   [ ] Integration sync, webhooks, dedupe, retry, reconciliation and
    disconnect tested.

-   [ ] AI core uses authorized live context and safe fallback.

-   [ ] Every source-PDF capability is mapped to requirements and
    roadmap.

-   [ ] Buyer intelligence, workflow, developer platform, analytics and
    cost controls included.

-   [ ] Agent tools scoped, audited and approval-gated.

-   [ ] WhatsApp/channel messaging follows consent and provider rules.

-   [ ] Jobs, integrations, messages and AI actions have truthful
    persisted status.

-   [ ] All visible controls work or are explicitly unavailable.

-   [ ] Paid costs approved before activation.

-   [ ] Documentation, tests, deployment and recovery steps exist.

## Decisions to validate before build

  -----------------------------------------------------------------------
  **Decision**                        **Required action**
  ----------------------------------- -----------------------------------
  Initial target verticals            Start with SMB/D2C/B2C; validate
                                      first categories with merchant
                                      interviews.

  Launch geography/currency           Confirm launch market and
                                      tax/currency rules before checkout.

  Payment provider                    Compare fees, methods, settlement,
                                      refunds, webhook reliability and
                                      compliance.

  WhatsApp provider                   Validate official platform/BSP
                                      onboarding, templates, pricing and
                                      policy.

  Shipping provider                   Select based on merchant demand,
                                      coverage, API and cost.

  AI providers                        Evaluate quality, privacy, latency,
                                      token price, limits and fallback
                                      per task.

  Hosting/database                    Verify actual environment and
                                      benchmark before final stack
                                      choice.

  Plans/quotas                        Define usage limits, overages and
                                      gross-margin model before launch.

  Legal/privacy                       Review applicable Indian and
                                      target-market privacy, consumer,
                                      tax, messaging and payment
                                      obligations.

  B2B/marketplace                     Keep architecture extensible; defer
                                      vendor settlement/commission until
                                      validated.
  -----------------------------------------------------------------------

# Appendix A --- Source PDF feature traceability

  ------------------------------------------------------------------------------------
  **PDF section and pages**           **DigiTechzo requirement**
  ----------------------------------- ------------------------------------------------
  One Connected AI Core, pp.6--7      AI-CORE-01 shared intelligence layer.

  Live Commerce Context, pp.8--9      AI-CORE-02 live
                                      catalogue/customer/order/inventory/fulfilment.

  AI Across Every Channel, pp.10--11  AI-CH-01 cross-channel intelligence.

  AI Storefront Builder, pp.12--13    AI-STOREFRONT-01 branded draft generation.

  AI Image Editor Magic Edit,         AI-IMAGE-01 product image enhancement.
  pp.14--15                           

  AI Cataloguing From Images,         AI-CAT-01 product fields, SEO and HSN candidate.
  pp.16--17                           

  AI-powered Semantic Search,         AI-SEARCH-01 intent-based search.
  pp.18--19                           

  Multilingual AI Voice Search,       AI-VOICE-01 voice discovery.
  pp.20--21                           

  AI Recommendations, pp.22--23       AI-REC-01 personalised, upsell and cross-sell.

  Custom AI Agent Workforce,          AI-AGENT-01 configurable role-based agents.
  pp.24--25                           

  Multi-Agent Orchestration,          AI-ORCH-01 master/specialist routing.
  pp.26--27                           

  Business Trained AI Agents,         AI-KNOW-01 business knowledge + live tools.
  pp.28--29                           

  AI Unified Support Dashboard,       AI-SUPPORT-01 omnichannel support workspace.
  pp.30--31                           

  AI-Powered WhatsApp Commerce,       AI-WA-01 WhatsApp shopping and support.
  pp.32--33                           

  AI-powered Logistics, pp.34--35     AI-LOG-01 fulfilment exception intelligence.

  AI for MSMEs / Mitra, pp.36--37     AI-MSME-01 merchant copilot.

  Conversational AI for Ecommerce,    AI-CONV-01 conversational shopping.
  pp.38--39                           

  Agentic Agri Commerce Assistant,    AI-IND-01 agri vertical template.
  pp.40--41                           

  Prebuilt Ecommerce Journeys,        AI-JOURNEY-01 workflow templates.
  pp.42--43                           

  Prebuilt Industry AI Bots,          AI-BOT-01 industry bot templates.
  pp.44--45                           

  Safeguarding Business Data,         AI-GOV-01 data ownership/security/governance.
  pp.46--47                           

  AI for Every Business Model,        AI-MODEL-01 B2B/B2C/D2C/B2B2C, multi-store,
  pp.48--49                           marketplace, hyperlocal.

  Enterprise Growth with AI Adoption, Overall strategy: intelligence across product,
  p.50                                sales, support and operations.
  ------------------------------------------------------------------------------------

# Appendix B --- Glossary

  -----------------------------------------------------------------------
  **Term**                            **Meaning**
  ----------------------------------- -----------------------------------
  Agentic commerce                    AI plans or executes bounded
                                      actions using tools under explicit
                                      permissions and controls.

  Connected store                     Existing third-party/custom
                                      commerce system connected without
                                      forced migration.

  Native store                        Storefront and commerce instance
                                      created/operated within DigiTechzo.

  Grounded AI                         AI answer based on authorized
                                      current source data, not
                                      unsupported model assumptions.

  Idempotency                         Repeated request/event creates one
                                      logical side effect, not duplicate
                                      orders/payments/messages.

  Source of truth                     System authorized to own a specific
                                      data domain/state.

  P0/P1/P2/P3                         Critical foundation / core /
                                      advanced / later expansion.
  -----------------------------------------------------------------------
