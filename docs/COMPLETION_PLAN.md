# Completion plan (to launch-ready)

Founder instruction (2026-12-19): build end to end without waiting for approval. Paid or live services are still wired as adapters and switched on only with a provider/key the founder supplies.

Status words: Running (a builder is on it now), Next, Later, Blocked (needs an outside decision or account).

## Wave 1 (running in parallel)

| ID | Work | Status |
|---|---|---|
| W1-1 | Order access token + unpaid-order stock expiry | Running |
| W1-2 | Storefront design engine: Apparel pack, section variants, customise, preview, publish, rollback | Running |
| W1-3 | Team invites, password reset, email verification, email outbox (fake provider) | Running |
| W1-4 | Merchant dashboard + usage screen (real data only) | Running |
| W1-5 | Platform staff two-step sign-in (BL-PLT-23) | Running |
| W1-6 | WooCommerce connector + encrypted credentials | Running |
| W1-7 | UI redesign: design system, app shell (sidebar / mobile tab bar), home, pricing, auth | Running |
| W1-8 | Chat Everything assistant: action registry, confirmations, voice input, merchant-owned AI key (any provider), Gemini adapter | Running |

## Wave 2 (after Wave 1 merges)

| ID | Work | Depends on |
|---|---|---|
| W2-1 | Merge, one migration sequence, full checks, fresh review + bug hunt, fixes | Wave 1 |
| W2-2 | Register assistant actions for design engine, team, dashboard, WooCommerce, domains | W1-2,3,4,6,8 |
| W2-3 | Product images: upload, resize, media library (local storage adapter; object storage later) | W1-2 |
| W2-4 | Size/colour variant form for Apparel, second industry pack (proves adaptive templates) | W1-2 |
| W2-5 | Blog CMS + SEO editor (Phase D), then AI blog drafts (Phase E) through the assistant provider | W1-8 |
| W2-6 | Entitlements and limits editor on the platform side (no commercial values hardcoded) | W1-4, W1-5 |
| W2-7 | Automation scheduler + quiet hours (automations do not run on their own today) | none |
| W2-8 | Coupons, shipping zones, tax/GST fields, returns and exchanges | W1-1 |

## Wave 3

| ID | Work |
|---|---|
| W3-1 | Unified operations: POS billing, invoices, stock audit, day closing (docs/UNIFIED_OPS.md Phases B-H) |
| W3-2 | Storefront shopper assistant (customer-side chat), customer accounts |
| W3-3 | Marketing creative studio + brand kit (image generation needs a provider) |
| W3-4 | Tamil + English interface strings across merchant UI |
| W3-5 | Shopify + custom-site connectors |
| W3-6 | Real Postgres full test run, load test, backup/restore drill, security pass, accessibility pass |

## Blocked on an outside decision or account (adapters ready or planned)

| Item | What is needed |
|---|---|
| Real online payments | Payment provider account (D-02) |
| Real email / WhatsApp / SMS | Messaging provider account (D-04) |
| Public domain, wildcard subdomains, SSL, backups schedule | Hosting (D-01) |
| Plan names and prices per currency | Founder team (D-07) |
| Object storage + CDN for images | Storage choice (D-11) |

## Launch gate (all must hold)

1. Every Wave 1-2 item merged with tests, fresh review and bug hunt, no open Critical/High.
2. Full run on real Postgres passes; load test and backup restore proven on the chosen host.
3. Real payment, email and domain flows verified with the chosen providers.
4. Platform staff sign-in uses two-step sign-in; rate limits in database mode.
5. Founder checklist walked through on mobile and desktop.
