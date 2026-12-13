**DIGITECHZO COMMERCE**

Multi-Industry Commerce Platform  
Industry Template & Adaptive Customization Strategy

*Product Strategy • 25 Industry Blueprints • Workflow Catalogue • Extensible Template Engine*

**Implementation input for the existing DigiTechzo Commerce project**

Version 1.0 \| 13 December 2026

# 1. Executive product definition

DigiTechzo Commerce should be designed as one multi-tenant commerce operating platform that can serve multiple industries through prebuilt, configurable industry operating templates. A merchant should not receive only a storefront theme. On onboarding, the platform should assemble a working commerce setup: relevant catalogue fields, product types, variants, inventory rules, order states, fulfilment steps, customer workflows, automations, reports, permissions and integration options.

The platform must support two complementary paths: (1) a merchant selects a ready-made industry template and configures it, or (2) a merchant in a new/unsupported industry uses the adaptive customization flow to compose a safe, validated business setup without requiring a new codebase.

## Product promise

“Start with a proven industry workflow. Adapt it to the way your business actually operates.”

## What this is — and is not

- It is a shared commerce foundation with reusable industry process blueprints.

- It is not 25 separate applications, 25 databases, or 25 hard-coded forks.

- An industry template includes operational logic and process defaults, not merely colours, page layouts or sample products.

- Merchant-level customization must be configuration-first. Code extensions are reserved for genuinely unsupported capabilities and must pass platform review.

- The platform should be industry-flexible, but not claim that every regulated workflow is legally compliant by default.

# 2. Product architecture: template composition model

Use a layered inheritance/composition model so templates remain maintainable:

| **Layer**                    | **Purpose**                                                                                | **Example**                                                                                                                                |
|------------------------------|--------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------|
| L0 — Commerce Core           | Universal capabilities shared by every merchant.                                           | Tenant/store, catalogue, cart, checkout, payments, orders, customers, inventory ledger, fulfilment, returns, permissions, billing, events. |
| L1 — Industry Archetype      | Reusable process patterns shared by related industries.                                    | Variant-led retail; batch/expiry-led goods; perishable inventory; made-to-order; B2B quotation.                                            |
| L2 — Industry Template       | Preconfigured fields, workflows, statuses, rules and dashboards for a specific industry.   | Cosmetics, apparel, packaged food, electronics, jewellery.                                                                                 |
| L3 — Subcategory Pack        | More specific defaults where workflows differ materially.                                  | Skincare within beauty; ethnic wear within apparel; frozen foods within food.                                                              |
| L4 — Merchant Configuration  | Merchant-specific settings, terminology, policies, custom fields and workflow adjustments. | A brand's shade names, return window, warehouse locations, approval rules.                                                                 |
| L5 — Extension / Integration | Approved external services or isolated extensions.                                         | Shipping provider, accounting system, POS, custom ERP connector.                                                                           |

Important: a merchant configuration should override defaults without modifying the underlying industry template. Template updates must be versioned, previewable and reversible.

# 3. The 25 launch industry templates

The following are recommended launch blueprints, prioritized for recurring catalogue/order/inventory activity and meaningful workflow differentiation. They are product hypotheses to validate with merchants; they are not claims that all businesses in an industry operate identically.

## 1. Cosmetics & Makeup

**Industry data model:** Shade/colour variants; finish, coverage, skin-type suitability; kits and bundles; testers/samples; batch/lot and expiry where applicable.

**High-frequency workflows:** Shade/variant stock; bundle availability; batch traceability; product recommendations; replenishment alerts; repeat-purchase reminders; returns hygiene rules.

## 2. Skincare

**Industry data model:** Skin concern, skin type, routine step, ingredients, usage frequency, pack size; routine bundles.

**High-frequency workflows:** Routine/bundle builder; ingredient and claim review fields; replenishment cycles; subscription/refill options; compatibility disclaimers; batch/expiry handling.

## 3. Apparel & Fashion

**Industry data model:** Size, colour, fit, fabric, pattern, season, gender/category; size charts; variant matrix.

**High-frequency workflows:** Size-colour matrix; low-stock by size; pre-orders; exchange-first returns; collection drops; back-in-stock alerts; sell-through by size/colour.

## 4. Footwear

**Industry data model:** Size system, width, material, use, colour, fit notes; region-specific size chart.

**High-frequency workflows:** Size-level stock; fit/size exchange; size availability finder; replenishment by size; product pairing; return reason analysis.

## 5. Jewellery & Accessories

**Industry data model:** Material, purity/grade where relevant, weight, dimensions, stone, certification, customisation, engraving.

**High-frequency workflows:** Made-to-order/custom request; high-value order verification; certificate attachment; insured shipping flags; repair/service requests; stock by design/material.

## 6. Herbal, Ayurveda & Natural Wellness

**Industry data model:** Ingredient/herb, formulation, form, pack size, intended use, directions, warnings, batch and expiry.

**High-frequency workflows:** Batch/expiry traceability; ingredient/specification records; lot-level recall readiness; repeat purchase; subscription/refill; claim approval and content review gates.

## 7. Vitamins, Supplements & Nutrition Products

**Industry data model:** Supplement type, ingredients, serving size, servings per pack, allergen/dietary information, batch/expiry, warnings.

**High-frequency workflows:** Batch/expiry and lot tracking; subscription/refill; stock rotation; product information validation; restricted claims review; order/market restrictions where configured.

## 8. Healthcare & Medical Supplies

**Industry data model:** Device/supply category, model, size, sterile status, lot/serial, expiry, warranty, documentation.

**High-frequency workflows:** Serial/lot traceability; expiry alerts; warranty/returns workflow; institutional quotation; restricted-item controls; document attachment and audit trail.

## 9. Pharmacy & OTC Retail

**Industry data model:** Product identifiers, strength/form/pack, batch, expiry, storage, prescription/OTC classification where legally applicable.

**High-frequency workflows:** Expiry-first stock rotation; batch traceability; prescription-required gating only where legally supported; pharmacist review integration; restricted catalogue controls; recall workflow.

## 10. Packaged Food & Snacks

**Industry data model:** Flavour, ingredients, allergens, dietary tags, net weight, shelf life, batch, storage.

**High-frequency workflows:** Batch/expiry; FEFO stock picking; combo packs; subscription/repeat order; shipping eligibility by product; recall/withdrawal workflow.

## 11. Fresh Grocery & Produce

**Industry data model:** Produce type, grade, origin, weight range, unit, freshness window, variable weight.

**High-frequency workflows:** Variable-weight pricing; cut-off windows; picking/substitution; freshness/expiry handling; delivery slots; stock availability by fulfilment location.

## 12. Bakery & Confectionery

**Industry data model:** Flavour, size, servings, custom message, preparation lead time, allergens, pickup/delivery date.

**High-frequency workflows:** Pre-order calendar; production capacity; custom cake request/approval; order cut-off; pickup slots; perishable inventory and waste tracking.

## 13. Restaurant, Cloud Kitchen & Specialty Food

**Industry data model:** Menu item, modifiers, add-ons, meal type, prep time, availability window, dietary/allergen info.

**High-frequency workflows:** Menu scheduling; modifier pricing; kitchen ticket/status; prep-time estimates; pickup/delivery routing; item availability and pause controls.

## 14. Beverages, Coffee & Tea

**Industry data model:** Blend, origin, roast/strength, grind, size, pack, freshness/roast date, subscription.

**High-frequency workflows:** Variant and grind selection; batch/freshness records; recurring delivery; bundle builder; stock/reorder by blend; subscriptions.

## 15. Electronics & Consumer Appliances

**Industry data model:** Brand/model, SKU, specs, compatibility, serial number, warranty, accessories.

**High-frequency workflows:** Serial tracking; warranty registration; compatibility cross-sell; installation/service booking; high-value fraud checks; return diagnostics.

## 16. Mobile Phones & Accessories

**Industry data model:** Device model compatibility, storage/colour, connector/type, warranty, serial/IMEI where appropriate.

**High-frequency workflows:** Compatibility mapping; accessory bundles; serial/IMEI controls where lawful; warranty workflow; trade-in enquiry; device-specific catalogue filters.

## 17. Home, Kitchen & Homeware

**Industry data model:** Dimensions, material, capacity, finish, care instructions, set contents, fragile/bulky flag.

**High-frequency workflows:** Dimension-based shipping; bundle/set inventory; fragile handling; installation/assembly options; damage claims; replenishment by SKU.

## 18. Furniture & Interior Products

**Industry data model:** Dimensions, material, finish, upholstery, configuration, made-to-order lead time, assembly.

**High-frequency workflows:** Quote/configuration requests; made-to-order production stages; delivery appointment; assembly scheduling; bulky freight; damage/installation claims.

## 19. Home Décor, Gifts & Personalised Products

**Industry data model:** Design, occasion, recipient, message, engraving/print, packaging, lead time.

**High-frequency workflows:** Personalisation proof approval; gift wrap/message; occasion reminders; made-to-order queue; delivery-date promise; gift receipt.

## 20. Baby, Kids & Toys

**Industry data model:** Age grade, size/fit, material, safety information, age suitability, variant.

**High-frequency workflows:** Age/category filters; bundle packs; gift lists; stock by size/variant; safety/document review fields; repeat essentials reminders.

## 21. Sports, Fitness & Outdoor

**Industry data model:** Sport/use, size, level, material, dimensions, compatibility, warranty.

**High-frequency workflows:** Kit/bundle builder; size/fit returns; equipment compatibility; seasonal campaigns; warranty/service workflow; replenishment.

## 22. Pet Supplies & Pet Care

**Industry data model:** Pet type, breed/size range, life stage, flavour, weight, ingredients, pack size.

**High-frequency workflows:** Pet profile-based repeat orders; food subscriptions; size/age recommendations; batch/expiry; reorder reminders; multi-pet customer profiles.

## 23. Books, Stationery & Educational Supplies

**Industry data model:** ISBN/edition, author/publisher, subject, grade, language, format, pack quantity.

**High-frequency workflows:** Edition/ISBN catalogue; school/office bulk orders; bundles/lists; pre-orders; institutional pricing; back-in-stock and reorder.

## 24. Automotive Parts & Accessories

**Industry data model:** Make/model/year/variant fitment, part number, OEM/aftermarket, dimensions, warranty.

**High-frequency workflows:** Vehicle fitment lookup; compatibility validation; quotation; serial/lot where relevant; return eligibility checks; dealer/B2B pricing.

## 25. Industrial, Hardware & B2B Supplies

**Industry data model:** Part/specification, grade, dimensions, unit of measure, MOQ, lead time, supplier, certifications.

**High-frequency workflows:** Bulk tier pricing; RFQ/quotation; customer-specific price lists; approval-based purchase orders; repeat procurement; credit terms/invoice workflows.

# 4. Shared high-frequency functionality across all industries

| **Capability area**              | **Reusable platform behaviour**                                                                                                                                                                           |
|----------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Merchant and store setup         | Business profile, industry/subcategory selection, store currency/locale/time zone, tax settings, locations, channels, staff roles, domain and storefront setup.                                           |
| Catalogue and product operations | Product types, configurable attributes, variants, bundles/kits, media, SEO fields, price lists, bulk import/export, draft/review/publish lifecycle.                                                       |
| Inventory operations             | On-hand, reserved, available and incoming stock; multiple locations; stock adjustments; transfers; low-stock thresholds; stock movement ledger; supplier references.                                      |
| Order lifecycle                  | Placed → payment state → accepted/review → picking/packing → shipped/ready for pickup → delivered/completed; cancellation, partial fulfilment, return, refund and exchange states configurable by policy. |
| Customer operations              | Profiles, addresses, order history, segments, consent/preferences, support notes, loyalty hooks and customer-specific pricing where enabled.                                                              |
| Payments, tax and documents      | Gateway configuration, payment reconciliation references, refunds with approval, invoice/credit-note generation, tax settings and audit events.                                                           |
| Fulfilment and delivery          | Shipping rules, pickup/delivery, serviceability, delivery slots, tracking events, packing instructions, shipping labels through integrations.                                                             |
| Promotions and retention         | Coupons, bundles, volume discounts, scheduled campaigns, back-in-stock, abandoned checkout/cart where identity and consent allow, replenishment reminders.                                                |
| Analytics and reporting          | Sales, gross/net revenue, order funnel, product performance, inventory ageing, stock-outs, returns, repeat purchase, customer cohorts and workflow outcomes.                                              |
| Automation and notifications     | Event-triggered workflows, conditions, delays, actions, frequency caps, quiet hours, opt-outs, retries, failure visibility and human approval gates.                                                      |
| Administration and governance    | Roles, permissions, audit logs, data export, API keys, webhooks, integration health, usage metering, subscription entitlements and tenant-level controls.                                                 |

# 5. Define workflows, not just feature checklists

Every feature must be specified as an end-to-end process. Use one standard workflow specification format across all 25 templates:

1.  Business objective and actor: who is trying to complete what job?

2.  Trigger: user action, schedule, stock threshold, payment event, delivery event or external webhook.

3.  Required data: fields, validation rules, source of truth and whether the field is mandatory or optional.

4.  Decision rules: conditions, thresholds, eligibility, exception paths and policy overrides.

5.  State transitions: allowed statuses, who can move between them and what is blocked.

6.  Actions and side effects: stock reservation/release, payment request, notification, fulfilment task, invoice, audit record.

7.  Failure and recovery: timeout, duplicate event, unavailable provider, partial failure, retry, manual reconciliation.

8.  Permissions and approvals: role checks and actions requiring human confirmation.

9.  Customer communication: channel, template, consent, language, timing and opt-out behaviour.

10. Reporting: what operational metric proves that the workflow is working?

# 6. Example workflow blueprints

## Apparel — size/colour stock and exchange

Product setup defines a size × colour variant matrix. Each variant has its own SKU and stock. Checkout reserves the exact variant. Pick/pack confirms the selected variant. If the customer requests a size exchange, the system checks return eligibility and replacement stock, creates an exchange case, reserves the replacement only after policy checks, and tracks reverse and forward fulfilment. Reports show exchange rate by style/size and size-level stock-outs.

## Cosmetics — shade discovery and replenishment

A product has shade variants and attributes such as undertone/finish/coverage. Search and filters use those attributes. Inventory is tracked per shade. Back-in-stock subscriptions are attached to a specific variant. After purchase, a consent-aware replenishment workflow can send a reminder based on merchant-defined product cycle; the reminder must not imply medical suitability or make unverified claims.

## Herbal / supplements — batch and expiry

Goods receipt records supplier, batch/lot, received quantity, manufacture/expiry dates and supporting documents. Stock is allocated using configured FEFO rules. Near-expiry alerts go to authorised staff. If a lot is recalled, staff can identify affected stock and orders, block further sale, and initiate an auditable customer/regulatory process appropriate to the merchant's obligations.

## Bakery — scheduled made-to-order item

Customer selects item, size, customisation and required date/time. The platform validates cut-off time and production capacity. A custom proof or clarification can enter an approval state. Once confirmed and paid, the system creates a production task and pickup/delivery slot. Changes after the cut-off follow a merchant-defined exception policy.

## B2B industrial — RFQ to repeat order

Buyer submits a request with specifications, quantity and delivery location. Sales staff prepare a quote using customer-specific price rules, MOQ and lead time. Buyer accepts; an order or purchase-order workflow begins. Credit/approval rules are checked before fulfilment. Repeat orders can be created from prior approved lines while revalidating price and availability.

# 7. New-industry automatic customization engine

A new industry should not force the engineering team to build a separate product. The onboarding engine should discover the merchant's operating pattern, map it to existing capabilities and generate a proposed configuration. AI may assist with classification and drafting, but deterministic validation and explicit merchant approval must control activation.

## Recommended onboarding sequence

**1. Business profile —** Collect business type, products/services sold, B2C/B2B/mixed model, sales channels, geography, fulfilment model, locations, order volume band and regulated-product indicators.

**2. Industry matching —** Suggest the closest industry template and archetype. Allow a merchant to choose a different template or a blended setup if the business genuinely spans categories.

**3. Workflow discovery —** Ask targeted questions about product options, stock tracking, order review, made-to-order steps, delivery/pickup, returns, subscriptions, approvals and customer communications.

**4. Capability mapping —** Map answers to existing core capabilities, industry modules, subcategory packs and configurable workflow nodes. Show unsupported requirements clearly.

**5. Configuration proposal —** Generate proposed product fields, product types, statuses, inventory rules, order workflow, dashboards, automations, permissions and integration recommendations.

**6. Validation and preview —** Run schema checks, conflicting-rule checks, permission checks, sample-order simulations and workflow dry runs. Show a preview before activation.

**7. Merchant confirmation —** Merchant reviews and approves the setup. High-risk rules, payment actions, refunds, regulated catalogue restrictions and external messages require explicit confirmation.

**8. Activate and learn —** Activate a versioned configuration. Track usage, exceptions and manual workarounds. Recommend improvements; do not silently change production workflows.

## Customization engine building blocks

| **Engine component**         | **What it should do**                                                                                                                                      |
|------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Industry classifier          | Suggest a template/archetype from structured answers; show confidence and alternatives.                                                                    |
| Capability registry          | Machine-readable catalogue of supported features, dependencies, entitlements and compatibility.                                                            |
| Attribute schema builder     | Create validated custom product/customer/order fields with type, options, units, visibility and indexing rules.                                            |
| Workflow composer            | Compose trigger-condition-action workflows from approved nodes; enforce state and permission rules.                                                        |
| Policy/rules engine          | Manage return windows, MOQ, stock allocation, delivery slots, approvals and other merchant policies.                                                       |
| Template inheritance manager | Apply base → archetype → industry → subcategory → merchant configuration with clear override precedence.                                                   |
| Simulation and validator     | Test sample product/order scenarios, detect missing fields, loops, conflicting automations and invalid transitions.                                        |
| Versioning and rollback      | Version every published template/configuration; preview diffs and roll back safely.                                                                        |
| AI configuration assistant   | Translate plain-language requirements into a proposed configuration, explain assumptions and ask for missing information; never deploy unapproved changes. |
| Extension boundary           | Flag requirements that cannot be represented safely by configuration and route them to a reviewed extension/API process.                                   |

# 8. Configuration data model — conceptual

The implementation team should map this conceptual model to the existing database and architecture rather than blindly creating duplicate tables.

| **Entity / concept**  | **Purpose / important properties**                                                                    |
|-----------------------|-------------------------------------------------------------------------------------------------------|
| IndustryTemplate      | template_key, name, version, archetype, supported capabilities, status, compatibility range.          |
| CapabilityDefinition  | capability_key, schema, dependencies, permissions, events, UI contribution, feature entitlement.      |
| ProductSchema         | product_type, attributes, variant dimensions, validation, units, searchable/filterable flags.         |
| WorkflowDefinition    | trigger, nodes, conditions, transitions, actions, retry policy, approval requirements, version.       |
| PolicyDefinition      | policy key, scope, rule expression, effective dates, override permission, audit requirement.          |
| MerchantConfiguration | tenant/store scope, selected template versions, overrides, custom fields, enabled capabilities.       |
| IntegrationProfile    | provider, scopes, credentials reference, webhook configuration, health, tenant/store scope.           |
| ConfigurationVersion  | version, author/source, diff, validation results, approval, activation time, rollback reference.      |
| WorkflowExecution     | tenant/store, workflow version, trigger event, state, idempotency key, outcome, error/retry metadata. |

All tenant/store ownership must be resolved and enforced server-side. Never trust a client-supplied tenant_id/store_id to authorize access. Custom fields and workflow payloads must also be tenant-scoped.

# 9. AI's role: assist configuration, do not invent business logic

- AI can interpret onboarding answers, recommend a likely template, draft custom attributes, suggest workflow steps and explain configuration choices.

- AI output must be converted into a typed configuration proposal and validated against the capability registry.

- AI must not create arbitrary executable code, bypass permissions, silently activate workflows or invent compliance status.

- Merchant approval is required before publishing generated configuration.

- For regulated or safety-sensitive product categories, require human review of claims, product data, restrictions and operational policies.

- AI calls must go through the existing managed AI gateway and usage ledger; do not add direct provider keys or a local model deployment as part of this specification.

# 10. Cross-industry safeguards and non-negotiable rules

- Tenant isolation across database queries, jobs, caches, files, search, AI retrieval, analytics, logs, integrations and webhooks.

- Idempotency and deduplication for payments, orders, stock movements, webhooks and workflow actions.

- Audit trails for price changes, refunds, order edits, inventory adjustments, permission changes and configuration publication.

- Human approval for consequential financial, destructive, legal or customer-impacting actions unless a narrowly scoped, explicitly approved policy permits automation.

- Consent-aware customer messaging; anonymous carts must not be used to contact an identifiable person without a known identity and valid channel consent.

- WhatsApp and other messaging must use supported official provider routes, approved templates where required, opt-out controls, quiet hours and frequency caps.

- Batch/serial/expiry, prescription, medical-device, food safety, tax and other regulated controls must be configurable and validated for each market; the platform must not represent a template as legal certification.

- Keep payment credentials, provider secrets and merchant integration tokens encrypted, least-privilege and tenant-scoped.

- Do not silently delete merchant data or block essential order/payment processing merely because a usage threshold is reached.

# 11. How to add this to the existing Claude Code project safely

This document is an additive product input. It does not authorise a rewrite, new architecture, database replacement, framework change or deletion of existing work. Claude Code must inspect the actual repository and existing project documents before proposing implementation.

## Required Claude Code operating instructions

11. First inspect the repository structure, README, architecture notes, product specifications, database schema/migrations, API routes, UI components, tests, environment configuration and existing agent/skill instructions.

12. Create an inventory of what already exists and map each capability in this document to: implemented, partially implemented, missing, conflicting, or unknown.

13. Treat existing approved architecture and prior founder decisions as authoritative unless a genuine conflict is found. Report conflicts; do not silently resolve them.

14. Do not duplicate an existing module, table, service, workflow engine or UI component. Extend the existing implementation where appropriate.

15. Do not copy code from unrelated/client projects or use client repositories as a base.

16. Before changing architecture or data models, present the impact, migration approach, risks, alternatives and required founder decision.

17. Propose an implementation sequence with small, testable phases. Preserve working functionality and maintain backward compatibility where feasible.

18. Build the capability registry and template composition foundation before hard-coding 25 individual templates.

19. Implement one representative template end-to-end first, validate the engine, then add the remaining templates as configuration/data packs wherever possible.

20. For each feature, provide the user journey, backend process, data model impact, permissions, events, failure handling, tests and acceptance criteria.

21. Never mark a feature complete because a screen exists. It is complete only when the full workflow works, is permission-safe, tenant-safe, tested and observable.

22. Do not make hosting upgrades, paid-service purchases, recurring subscriptions, provider commitments or commercial pricing decisions without founder approval.

23. At the end of each phase, report files changed, migrations, tests run, known limitations, security considerations and the next approval needed.

# 12. Recommended implementation roadmap

| **Phase**                                      | **Deliverables / exit condition**                                                                                                                                           |
|------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Phase 0 — Existing-system audit                | Repository and documentation inventory; capability map; architecture fit/gap report; identify reusable components and conflicts. No destructive changes.                    |
| Phase 1 — Template foundation                  | Capability registry, template schema, inheritance/override model, configuration versioning, validation framework, permissions and audit trail.                              |
| Phase 2 — Core workflow primitives             | Product schemas/variants, inventory rules, order state machine, returns, fulfilment, customer segments, notification and workflow primitives.                               |
| Phase 3 — Pilot template                       | Select one operationally rich but manageable industry with pilot merchants. Implement full setup-to-order-to-fulfilment-to-return loop and validate template customization. |
| Phase 4 — First 5 templates                    | Add the next most demanded templates as configuration packs; measure setup time, missing capabilities and manual workarounds.                                               |
| Phase 5 — Expand to 25                         | Release templates in waves based on merchant demand, workflow reuse, compliance readiness and support capacity.                                                             |
| Phase 6 — Adaptive onboarding                  | Industry discovery, workflow questionnaire, AI-assisted configuration proposal, simulation, approval and safe activation.                                                   |
| Phase 7 — Connected and intelligent operations | Integrations, workflow analytics, recommendations and controlled AI assistance built on reliable event/data foundations.                                                    |

# 13. Prioritisation and launch gates

Do not build all 25 templates at equal depth before validating demand. Keep the 25-template product vision, but release by evidence.

| **Gate**                  | **Evidence required before moving forward**                                                                                          |
|---------------------------|--------------------------------------------------------------------------------------------------------------------------------------|
| Template readiness        | A merchant can onboard, configure catalogue, process a real order, fulfil it, handle a cancellation/return and see accurate reports. |
| Workflow reliability      | State transitions, stock reservation, payment reconciliation, retries, duplicate events and audit records pass tests.                |
| Configuration safety      | Merchant overrides do not break the base template; template upgrades show diffs and support rollback.                                |
| Industry fit              | Pilot merchants confirm that the default workflows match their real operations; exceptions are captured and classified.              |
| Scalability and isolation | Load tests and tenant-isolation tests pass for APIs, jobs, caches, files, search, analytics and AI retrieval.                        |
| Commercial readiness      | Support effort, onboarding time, provider costs, infrastructure usage and retention are measured before pricing/limits are promised. |

# 14. Success metrics

- Time to first usable store and time to first successful order.

- Percentage of onboarding completed with template defaults versus manual configuration.

- Number of custom code changes required per merchant (target should trend down).

- Workflow completion and failure rates by industry and workflow version.

- Manual intervention rate and top exception reasons.

- Order, payment, inventory and fulfilment accuracy.

- Template adoption, active usage of industry-specific capabilities and merchant retention.

- Support tickets and onboarding hours per merchant.

- Gross margin/contribution per merchant after infrastructure, integrations, AI and support costs.

# 15. Decisions that still require founder validation

- Which 3–5 industries have the strongest access to pilot merchants and fastest validation path?

- Which geographies and regulatory environments are in the first release scope?

- Which integrations are essential for the first pilot versus later waves?

- Which industry workflows are mandatory defaults and which are optional capabilities?

- What level of merchant-side self-service customization is allowed before requiring assisted onboarding?

- What is the policy for custom extensions: platform-only configuration, approved partner extensions, or a controlled developer SDK?

# 16. Final product principle

**One platform. Twenty-five ready-to-operate industry blueprints. An adaptive engine for everything beyond them.**

The defensible asset is not the number of templates. It is the quality of the operational process models behind them, the reusable capability system that powers them, the merchant-specific configuration and event history, and the safe ability to adapt without fragmenting the platform.
