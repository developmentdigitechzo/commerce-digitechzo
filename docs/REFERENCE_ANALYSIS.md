# Reference analysis: two earlier client stores (read-only)

Source: the founder's earlier single-merchant stores for two clients (a hijab brand and a saree-blouse brand). Read-only, shallow copies; nothing was changed and **no code was copied**. This lists features and feel to rebuild natively. Maturity comes from handover notes plus file sampling, not from running either site.

## Shared feature set (what merchants of both stores actually used)
| Area | Both have | Native plan |
|---|---|---|
| Storefront | Home with many sections, shop, category, product, wishlist, about, contact, policies | Default template (T1): sections as blocks a merchant can reorder/hide |
| Product page | Gallery, options/sizes, stock label, pincode ETA, sticky buy bar, notify-me when sold out | Core (M3 done) + M6 |
| Cart and checkout | Drawer, server-priced totals, coupon, guest checkout, exit-intent offer | Core M6; prices only ever computed on the server |
| Payments | Razorpay (+COD in one) | Behind a payment adapter; fake + COD first; provider needs founder approval (D-02) |
| Discounts | Coupons, combos/bundles, bulk tiers | Coupons core; combos/bundles add-on |
| Orders | Status flow, restock on cancel, customer cancel request | Core, with the persisted state machine |
| Customers | Accounts, Google login, WhatsApp OTP login, CRM tiers, consent | Core accounts; WhatsApp OTP after messaging decision |
| Reviews | Submit, moderate, request after delivery | Add-on |
| Content | Blog, policy pages, banners, announcement bar, popups | Pages core; blog/popups add-on |
| SEO | Sitemap, robots, JSON-LD, AI SEO writer | Core SEO basics; AI writer add-on (AI gateway) |
| Messaging | WhatsApp automations (15-19 journeys), caps, quiet hours, opt-in, broadcasts, email, push | Add-on on top of the automation module already built |
| Loyalty | Points, tiers, referral (hijab store) | Add-on |
| AI | Stylist chat, SEO writer, photo studio, admin copilot | Add-ons via the AI gateway, usage-capped |
| Admin | Dashboard, products, categories, orders, customers, reviews, banners, settings, integrations, automations, subscribers, messages; roles + audit log (hijab store) | Admin shell exists; screens added per module |

## Look and feel to offer as theme presets (tokens, not code)
| | Hijab store | Saree store |
|---|---|---|
| Mood | Boutique, feminine, premium | Heritage, warm, cinematic |
| Palette | Plum/magenta/blush with gold accents | Rani wine-pink, temple gold, cream |
| Type | Serif display + clean sans + script accent | Serif display + sans + script accent |
| Motion | Pinned hero story, petals, drape reveals | Smooth scroll, parallax, pinned horizontal story |
| Mobile | Bottom tab bar, sticky add-to-cart, PWA, safe-area | Bottom bar, sticky buy bar, 1-tap buy sheet |
Plan: ship one clean default theme plus these two as presets (colours, fonts, section order), motion as optional blocks that respect reduced motion. Heavy effects are off by default (both stores risk slow phones).

## Not to repeat (found in both)
- Single tenant everywhere (brand in code, one admin, global keys, one settings row). Our model avoids all of it.
- Secrets or credentials committed, default admin password shown on a login page, session-secret fallbacks.
- Two storage modes (JSON files and Postgres), generic key-value blobs for queues and logs, uploads in the database or on local disk, no stock ledger.
- In-process timers for automations, in-memory rate limits.
- Minimum-order and shipping rules enforced only in the browser or hardcoded to one state; no GST invoice, returns/refunds, courier API.
- Upload endpoint without type/size limits; images not optimised.

## Gaps both stores had that the platform should cover
GST/tax invoice, returns and refunds, courier/tracking integration, role-based access, real tests in CI, checkout payment tests.

## Next
Default store template (T1), subdomain routing (T2), then M6 storefront/cart/checkout, using this list as the checklist.
