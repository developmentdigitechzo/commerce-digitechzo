# Product differentiation: six pillars

Source: founder input, 13 Dec 2026. The point is not "more features". It is six things that work together. Use these as a check on every backlog item: which pillar does it serve, and does it keep the pillars connected?
Marketing rule (CLAUDE.md rule 9): describe a pillar as available only when it is built and tested. "Planned" stays "planned".

| # | Pillar | What it means for the build | Built today | Not built yet |
|---|---|---|---|---|
| 1 | One unified merchant experience | One tenant model, one admin, one status vocabulary, one catalogue and stock ledger for online, shop and connected stores. No separate tools to stitch together | Single admin for stores, products, orders, template, storefront; shared tenant, events, status, usage, AI gateway | Unified dashboard numbers, Super Admin, team roles beyond 5, mobile nav (BL-OPS) |
| 2 | Industry-specific business workflows | Industry changes fields, stock rules, order flow, automations and reports, not just colours | Template engine (capability registry, packs, versioned apply/rollback), Apparel pack as data | Size/colour in product form, 2nd industry, per-industry workflows and reports |
| 3 | AI content, SEO and creative studio | Blog, SEO and marketing images that use the merchant's own catalogue and brand, with human approval | AI gateway + usage ledger + caps (fake provider). Phase A (SEO, domains) and G (brand profile) in progress | Blog CMS, AI drafting, media library, creative studio; needs AI/image provider and storage decisions |
| 4 | Adaptive customization for a new industry | Add an industry as a data pack plus a few capabilities, without forking code | Pack inheritance (base, archetype, industry), planned-vs-available honesty, rollback | Pack authoring checks, 2nd/3rd industry to prove the engine is generic |
| 5 | Online, offline, inventory, billing together | One order and one stock ledger whatever the channel (web, POS, marketplace register) | Orders, append-only stock ledger, COD/online (fake) payments, idempotent checkout | Order channel, locations, POS, bills/invoices, returns, daily closing, audit export (UNIFIED_OPS.md) |
| 6 | Easy for non-technical merchants | Mobile-first, plain language, few steps, preview before publish, Tamil + English, no developer needed | Mobile-checked screens, plain status copy, publish checklist, preview | Tamil/English UI, guided onboarding flow end to end, contextual help |

## How this changes decisions

1. **Connect before feature.** Prefer work that links two pillars (for example: a blog post that links products, uses the brand profile, shows in the sitemap, and meters AI use) over a standalone feature.
2. **One source of truth.** A fact (price, stock, brand voice, claim list) lives in one table and is read by every pillar. No copies.
3. **Simple surface, controlled depth.** Defaults must work with zero setup; advanced options sit behind progressive disclosure. No raw CSS, no page-builder freedom.
4. **Prove it with a second industry.** Pillar 4 is only true after a second industry is added as data. That is why the second-industry decision matters.
5. **Journey tests across pillars.** Add cross-pillar e2e journeys: create store, pick industry, set brand, add product, publish with SEO, order online and in shop, see one stock number.

## Where the current plan already covers it

- Phase A (domains, SEO) and Phase G (brand profile) serve pillars 1, 3 and 6.
- Planned B, C (design engine, customization, full preview) serve pillars 2, 4 and 6.
- Planned D, E, F (blog, AI blog, media, creatives) serve pillar 3.
- UNIFIED_OPS phases B to H serve pillar 5.
- Gap: pillar 6 has no dedicated owner yet. Proposal: a "merchant ease" pass at each milestone (mobile 390 px check, plain-language review, step count for the key journeys) recorded in the feature register.
