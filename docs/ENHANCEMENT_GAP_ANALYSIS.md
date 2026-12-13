# Growth Studio enhancement: integration and gap analysis

Source: founder message "AI-Powered Website Experience, CMS, SEO & Marketing Studio" (12 modules).
Status: **analysis only. No code changed. Waiting for founder approval before any build.**
Legend: EXISTS = in the repo and tested. PROPOSED = not built.

## 1. What already exists (reusable)

| Need | Existing piece | Reuse |
|---|---|---|
| Public store address (subdomain) | `stores.slug`, `store-slug.ts`, `src/proxy.ts` (`<slug>.STORE_ROOT_DOMAIN` and `/s/<slug>`) | Module 1 builds on it |
| Storefront theme + sections | `store_themes` (preset, tagline, ordered `sections` jsonb), `src/lib/storefront-themes.ts` (3 token sets), `storefront-admin.ts` | Module 6/7 extend |
| Content pages | `store_pages` (slug, title, plain-text body, published) | Static page SEO |
| Preview before publish | `/app/stores/[id]/preview/**` | Module 8 extends |
| Industry template engine | capability registry, packs (base, archetype, industry), versioned apply/rollback, Apparel pack | Design packs plug in here |
| Catalogue | products, variants, categories, stock ledger | Blog links, creatives, SEO |
| Managed AI gateway | `ai/service.ts`: router, redaction, usage ledger, per-tenant caps, fake provider only | Modules 3, 5, 9 call it |
| Usage + entitlement base | `usage_counters`, `platform_prices` (empty price book), publish checklist | Module 11 extends |
| Permissions | `ai.use/read/manage`, `storefront.manage`, `template.manage`, `catalogue.*` | Add new actions |
| Currency, checkout, orders | merged | Preview of cart/checkout |

## 2. What is missing (all PROPOSED)

| Module | Missing today |
|---|---|
| 1 Domains | Custom domain table, DNS check, SSL status, primary domain, www redirect, publish/unpublish flag. Only slug subdomain exists |
| 2 Blog CMS | Everything: posts, revisions, categories, tags, schedule, templates, article blocks |
| 3 AI blog | Prompts, outline then draft flow, human-approval gate. Gateway exists but only a fake provider |
| 4 SEO | No meta fields, canonical, sitemap, robots, Open Graph, structured data, redirects. No `generateMetadata` on storefront pages |
| 5 Marketing studio | No media library, no object storage, no image provider, no creative directions or sizes |
| 6 Design engine | Only 3 colour token sets and a flat section list. No per-industry layouts or section variants |
| 7 Homepage customization | Show/hide and reorder exist. Variants, hero image, per-section content, featured products do not |
| 8 Full preview | Preview exists for the store. Blog pages and per-device switch do not |
| 9 Brand profile | None. Capability exists only as AI redaction |
| 11 Entitlements | Counters exist. No entitlement table, no included vs billable split, no price book values |

## 3. Database and API changes (proposed, additive)

| Group | New tables |
|---|---|
| Domains | `store_domains` (hostname, verification token, dns_status, ssl_status, is_primary, checked_at), `store_publish_state` |
| Design | `design_packs` (code-defined, not DB), `store_sections` (store_id, key, variant, content jsonb, sort, visible), `store_design_versions` (append-only, rollback) |
| Blog | `blog_posts`, `blog_post_revisions`, `blog_categories`, `blog_tags`, `blog_post_products` |
| SEO | `seo_meta` (entity_type, entity_id, title, description, canonical, robots, og), `redirects` (validated, loop-checked) |
| Media | `media_assets` (store_id, product_id, kind, dims, format, status, source/rights, storage_key) |
| Creative | `creative_jobs` (status machine: queued, running, needs_review, ready, failed), `creative_directions` (code-defined) |
| Brand | `brand_profiles` (one per store: voice, audience, approved and prohibited claims, colours, language) |
| Entitlements | `plan_entitlements` (key, limit, unit), `tenant_entitlements`, usage rows split into included, billable, provider cost, merchant charge |

Every table carries `tenant_id` and the composite store FK, plus a cross-tenant test (existing rule).
New actions: `domain.manage`, `blog.read/write/publish`, `seo.manage`, `media.manage`, `creative.use`, `brand.manage`.
Public API stays read-only through the existing storefront resolver (slug or verified domain), never reading tenant from the request body.

## 4. How the main pieces would work

**Industry design engine.** A design pack is code (like the Apparel pack), versioned, and defines: tokens, type scale, spacing, product card style, hero layouts, section list, mobile order. Sections are a fixed registry (12 section types, 3 to 10 variants each). The store keeps `{key, variant, content}`. The merchant chooses from variants only; no CSS or HTML input. Composition takes industry, then loads the pack, then fills sections from real products/categories, and skips sections that have no data. Honest note: ten polished variants per section for every industry is a large design job. Plan: Apparel fully first, then 2 more industries; counts per section grow over time.

**Blog and SEO tied to catalogue.** Posts reference products and categories by id (not copied text), so price or stock changes stay correct and archived products drop out. SEO rows are one table keyed by entity, so product, category, page, blog and home all use one editor. Sitemap and robots are generated from published, indexable rows only. Search volume, ranking and traffic numbers are not shown anywhere (nothing to source them from).

**AI marketing studio.** The original product photo is stored as a protected asset and is never sent to a model to be redrawn. The model generates only the background or scene; the product is composited on top. The studio is blocked until a real image provider and object storage are approved. Until then it can only show the flow with the fake provider, labelled as a demo. Output sizes are configuration. Creative directions are code-defined prompts (10 listed in the brief).

**Brand knowledge profile.** One row per store, loaded server-side by tenant and store. It is passed to the AI gateway as structured context after redaction. Approved and prohibited claims are enforced as a checklist the merchant must tick before publishing generated text. Nothing crosses tenants because the loader takes `ctx.tenantId` like every module.

**Entitlements and AI usage.** All Growth features check one `hasEntitlement(ctx, key)` and write to the existing AI ledger with a `featureKey` (for example `blog.draft`, `creative.image`). Each ledger row keeps provider cost and merchant charge as separate fields. No limits, allowances or prices are set in code; they stay empty until you approve values. Enforcement follows the existing rule: block new AI generation or uploads at the limit with a clear message, never block checkout, orders or published content.

## 5. Risks and infrastructure limits

| Risk | Detail |
|---|---|
| Real hosting needed | Custom domain DNS and SSL cannot be proven in the sandbox. We build the checker and statuses, and say "not verified" until a real host exists. We must never show "connected" before DNS and SSL succeed |
| Paid services | Image generation, object storage and CDN, and a real text model are all paid or data-sensitive. Each needs your approval with cost first |
| Image accuracy | Cannot be guaranteed by a model. The protected-asset approach is the only safe design |
| Regulated content | Healthcare, supplements, herbal: human review gate plus approved-claims list; no compliance claim |
| Design volume | The 10-variants request is the largest effort in the brief |
| Overlap | Existing `/app/stores/[id]/template` and `/storefront` screens must be extended, not duplicated |

## 6. Recommended sequence

The brief's order is sound. Proposed changes: (a) put the SEO table and sitemap into Phase A, because storefront metadata is cheap now and painful to retrofit; (b) move brand profile (G) before the AI phases (E, F) because both consume it; (c) split F into F1 (media library + upload + resize, no AI) and F2 (AI generation) so F1 can ship without a provider.

| Phase | Content | Needs founder decision? |
|---|---|---|
| A | Domains + publish state + SEO meta + sitemap/robots | Hosting for real DNS and SSL |
| G | Brand profile | No |
| B | Design registry + Apparel pack + auto composition | Second industry |
| C | Homepage customization + full preview (incl. blog pages once D exists) | No |
| D | Blog CMS + SEO editor | No |
| H1 | Entitlement tables + metering (no values) | Plan values later |
| E | AI blog assistant (fake provider, then real) | AI provider + data tier |
| F1 | Media library | Storage/CDN |
| F2 | AI creatives | Image provider |

Nothing above starts until you approve this plan. Existing backlog items it overlaps: BL-PLT, BL-OPS-11 (media), BL-USG (limits), D-01 hosting, D-03 AI, D-11 storage.
