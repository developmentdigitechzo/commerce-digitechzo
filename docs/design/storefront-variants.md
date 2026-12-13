# Storefront section and variant catalogue

Companion to [../DESIGN.md](../DESIGN.md) section h. Everything here is **PROPOSED** unless marked EXISTING. EXISTING today: sections `featured_categories`, `product_grid`, `about_teaser` (`src/lib/storefront-themes.ts`), one hero layout and one product card (`src/components/storefront/`), 3 colour presets. Section content always comes from real data; a section with no data is skipped. Image slots show a labelled placeholder until media storage exists (never a fake photo). Text is live HTML, never baked into an image.

Ids are stable keys stored with the store's section config (`{key, variant, content}`); merchants choose from variants, never from CSS.

## 1. Hero variants (12)

| Id | Name | Intent | When to use | Data it needs | Mobile behaviour (390 px) |
|---|---|---|---|---|---|
| `hero.split` | Split editorial | Brand statement beside a strong image | Default for image-led brands (Apparel default) | Headline, optional subhead, 1 CTA (+1 secondary), 1 image (4:5) | Image first at 4:3 crop, copy below, CTAs stack full width |
| `hero.fullbleed` | Full-bleed lookbook | Immersive single image | Seasonal campaign with a high-quality image | Headline, 1 CTA, 1 image (3:2 desktop, 4:5 mobile art-directed crop via focal point) | Image full width 4:5; text on a solid band under the image (no text over busy areas); scrim only if contrast guard needs it |
| `hero.statement` | Centred statement | Message without an image | Fallback when no hero image is uploaded; text-led brands | Headline, subhead, CTA | Same layout; 32 px type; no image slot |
| `hero.trio` | Collection trio | Route shoppers to three categories | Stores with 3+ categories | 3 categories (name, image optional), headline | Vertical stack of three 16:9 tiles, or 3-up horizontal snap scroll |
| `hero.mosaic` | Stacked mosaic | One large tile and two small | Campaign plus two sub-collections | 3 targets (category/collection/product), 3 images, 3 labels | Large tile on top, two small side by side below |
| `hero.spotlight` | Product spotlight | Sell one product | New launch or hero product | 1 active, in-stock product (image, name, price) | Image on top, name, price, Add to cart; price from data only |
| `hero.speccallout` | Spec callout (Electronics default) | Product with 2 to 3 labelled facts | Gadget launch | 1 product + up to 3 spec rows from attributes | Image on top, specs as a 3-row list, CTA full width |
| `hero.shades` | Shade routine (Cosmetics default) | Product on a tint with shade choices | Beauty launches | 1 product with variants that have swatch values, headline | Image on tint, swatch row (44 px targets), CTA |
| `hero.carousel` | Two-slide hero | More than one message | Two parallel campaigns | 2 or 3 slides, each headline, CTA, image | Manual swipe and visible Previous/Next buttons and dots (44 px). **No autoplay.** Slide 1 is the LCP image |
| `hero.offer` | Offer band | Compact promotional strip | Sale or free-shipping message | Headline, optional end date (merchant entered), CTA | Single row, text wraps to two lines, CTA full width |
| `hero.search` | Search-led | Large catalogues | 200+ products or catalogue-first stores | Search box, up to 6 category chips | Search 44 px full width, chips in scroll row |
| `hero.loop` | Short muted loop | Motion for premium brands | **Blocked**: needs media storage and video transcoding (not approved). Poster image shown under reduced motion | Poster image + video asset | Poster only; video disabled on data saver |

## 2. Other section catalogue

| Id | Name | Intent | When to use | Data it needs | Mobile behaviour | Variants |
|---|---|---|---|---|---|---|
| `ann.bar` | Announcement bar (EXISTING) | One short line above the header | Shipping or sale note | Text 90 chars max | One line, wraps to two, no marquee | `static`, `dismissible` (dismiss stored in browser only), `link` |
| `hdr.main` | Header | Brand, Shop, search, bag | Always (required) | Logo or store name, nav links (max 6), cart | Logo, search icon, bag; nav in a sheet | `inline` (EXISTING), `centered-logo`, `search-bar` (full width search row) |
| `cat.tiles` | Categories | Route to categories | 3+ categories with products | Categories with product count > 0, optional image | 2 columns | `tiles` (image + name), `circles` (round image, apparel/cosmetics), `text-list` (no images; EXISTING style), `with-counts` |
| `prod.grid` | Product grid (EXISTING `product_grid`) | Latest or chosen products | Always when products exist | Products (image, name, price, availability; pack slots) | 2 columns | Card styles `portrait-swatch` (Apparel), `tint-shade` (Cosmetics), `spec-card` (Electronics), `plain` (EXISTING), `compact-list` (dense, 1 column with 96 px image) |
| `prod.rail` | Product rail | Horizontal collection (new, on sale) | Collections of 6 to 12 | Merchant-chosen collection or category | Snap scroll, peek next card, visible arrows hidden on touch | `scroll`, `grid-4` |
| `prod.bestsellers` | Best sellers | Social-proof ordering | **Blocked** until real order data exists; shows nothing until then | Order counts per product (real) | 2 columns | `grid`, `rail` |
| `story.teaser` | About teaser (EXISTING `about_teaser`) | Brand story | Merchant has a published About page | First paragraph of About | Text, 1 link | `text`, `image-left`, `image-top` |
| `feature.editorial` | Editorial feature | Image plus short story with a product link | Lookbook, collection story | Image, 60-word text, 1 linked product or category | Image first | `left`, `right`, `full-width` |
| `trust.band` | Trust band | Merchant-stated facts (delivery, exchange, care) | Merchant has published policies | Up to 4 items, each from a published policy or merchant text (no invented claims, no badges for certifications we cannot verify) | 1 column list | `icons-row`, `text-only` |
| `size.guide` | Size guide band (Apparel) | Reduce size uncertainty | Apparel with size options | Merchant-entered chart (table) | Link opens a full-height sheet | `link`, `inline-table` |
| `ingredients` | Ingredient highlights (Cosmetics) | Key actives | Cosmetics with ingredient data | Up to 6 ingredient + one-line benefit, from product attributes | Accordion | `list`, `icons` |
| `howto` | How to use (Cosmetics) | Usage steps | Cosmetics | 3 to 5 steps, text only | Numbered list | `steps` |
| `compare.table` | Comparison (Electronics) | Compare up to 4 | Electronics with spec attributes | Spec rows with units | Stacked key/value per product; sticky row labels not used | `table`, `tray` |
| `faq` | FAQ | Answer pre-purchase questions | Merchant-entered Q&A | 3 to 8 Q&A | Accordion, 44 px summaries | `accordion` |
| `reviews` | Reviews | Social proof | **Blocked**: reviews feature not built | Real moderated reviews | | |
| `newsletter` | Email signup | Capture subscribers | **Blocked**: messaging/consent not built (D-04) | Consent text, list | | |
| `blog.latest` | Blog highlights | Content marketing | **Blocked**: blog CMS not built | Published posts | 1 column | `cards` |
| `footer.main` | Footer | Policy links, contact, social | Always (required) | Pages, contact, social links, payment methods the merchant actually enabled | Accordion columns | `columns`, `compact`, `centered` |

Not offered, by rule: popups on load, exit-intent offers, countdown timers that are not backed by a real end date, "X people are viewing" counters, fake scarcity, third-party embeds, Instagram feeds.

## 3. Product card styles

| Id | Pack | Media | Body slots | Rules |
|---|---|---|---|---|
| `portrait-swatch` | Apparel | 4:5, second image on hover (fine pointer only) | Title, price, up to 5 colour swatches + "+n", size chips, "New" tag within merchant window | Sold-out size struck through with `aria-label`; no ratings until reviews exist |
| `tint-shade` | Cosmetics | 1:1 on tint tile | Title, price, shade count or swatches (44 px targets on tap), concern tag | Claims only from the approved claims list |
| `spec-card` | Electronics | 1:1 on neutral | Title, 3 key specs, price, stock line, Compare checkbox | Specs hidden when absent; checkbox is a 44 px target |
| `plain` | All (EXISTING) | 4:5 placeholder tile or image | Title, price, stock note | The fallback style |
| `compact-list` | All | 96 px square | Title, price, stock | Used in search results and cart suggestions |

## 4. Pack comparison (structure)

| | Apparel `apparel-fashion` | Cosmetics `cosmetics-beauty` | Electronics `electronics-gadgets` |
|---|---|---|---|
| Allowed heroes | split (default), fullbleed, statement, trio, mosaic, offer, carousel | shades (default), split, statement, spotlight, offer | speccallout (default), spotlight, search, offer, statement |
| Default home order | ann, hdr, hero, cat.tiles (circles or tiles), prod.grid, feature.editorial, story.teaser, size.guide, footer | ann, hdr, hero, prod.rail (bestsellers when real), ingredients, howto, prod.grid, story.teaser, footer | ann, hdr (search-bar), hero, cat.tiles (with-counts), prod.grid (spec-card), compare.table, trust.band, footer |
| Required data slots | size, colour axes; fabric, care, fit | shade swatch; ingredients; usage steps | spec attributes with units; warranty text |
| Listing filters | size, colour, category, price | concern, skin type, shade, price | spec facets, brand, price, compare |
| PDP | Gallery rail, size then colour, accordions, sticky bag bar | Benefits, shade picker, ingredients accordion, sticky bar with selected shade | Key-spec strip, tabs, spec table, sticky price bar |
| Radius / density | 0 to 2 px, airy | 12 px, soft | 8 px, compact |
| Display type | System serif | System sans 600 | System sans 600 |
| Motion | subtle image fade | subtle | none |

## 5. Mobile composition rules (all packs)

| Rule | Detail |
|---|---|
| Order | Announcement, header, hero, primary product section within the first two scrolls |
| Grid | 2 columns at 360 to 767 px, 3 at 768, 4 at 1024+; 1 column only for `compact-list` and spec tables |
| Targets | All 44 x 44 px; swatches 32 px visual with 44 px hit area |
| Sticky | PDP: sticky buy bar once the buy box leaves the viewport; sits above the safe-area inset; never covers the cart toast |
| Images | Explicit aspect-ratio boxes (no layout shift); `loading="lazy"` below the fold; the hero image is the only eager image |
| Type | Display clamps to 32 px minimum; body never below 16 px |
| Overflow | No horizontal page scroll; rails scroll inside their own container |

## 6. Data truthfulness rules

| Rule | Detail |
|---|---|
| Availability | In stock, low stock, sold out come from the stock ledger only |
| Price | Always formatted from the product's stored minor units; no "was" price unless the merchant stored a compare-at value |
| Claims | Trust items, ingredient benefits and warranty come from merchant-entered or brand-profile text; the platform adds no certification, award or guarantee wording |
| Placeholders | Missing images show the labelled typographic tile (EXISTING `PlaceholderTile`) |
| Empty | A store with no products shows the pack's empty message, not sample products |
