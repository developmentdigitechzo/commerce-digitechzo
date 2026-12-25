# Design definition

Single UI design definition for DigiTechzo Commerce ("Commerce, Connected."). Authority: [specs/Visual_Quality_Anti_Vibe_Coding.md](specs/Visual_Quality_Anti_Vibe_Coding.md); navigation: [specs/UI_Interface_User_Navigation_Specification_Revised.md](specs/UI_Interface_User_Navigation_Specification_Revised.md); status: [specs/Visibility_of_System_Status_Specification.md](specs/Visibility_of_System_Status_Specification.md); quality gates: [specs/Universal_Product_Quality_and_Execution_Standards.md](specs/Universal_Product_Quality_and_Execution_Standards.md) section 9. This document extends the approved direction and the code that exists; it does not replace the architecture (directive section 2).

Visual reference: [design/styleguide.html](design/styleguide.html) (static, no network). Storefront catalogue: [design/storefront-variants.md](design/storefront-variants.md).

Section l (visual system v2, 2026-12) supersedes token, component and shell rows in sections c, d and f where they differ.

Labels used everywhere: **EXISTING** = in `src/app/globals.css`, `src/components/*` or a shipped screen today. **PROPOSED** = defined here, not built. Nothing EXISTING is renamed; a PROPOSED token never shadows an EXISTING name. Unbuilt capabilities are shown as "unavailable", never as complete (CLAUDE.md rule 4).

## a. Design principles

Direction: calm, confident, precise. Deep navy + white + graphite, one restrained teal accent. Premium means precision (alignment, truthful states, restraint), not decoration.

### Principles mapped to the six differentiation pillars ([DIFFERENTIATION.md](DIFFERENTIATION.md))

| # | Pillar | Design rule that serves it |
|---|---|---|
| 1 | One unified merchant experience | One shell, one status vocabulary, one set of components. A fact (price, stock, status) looks identical wherever it appears. Online, shop and connected stores share the same list, detail and form patterns; only labels change |
| 2 | Industry-specific workflows | Industry changes fields, section variants and defaults, not the admin chrome. The admin stays identical across industries; the storefront pack changes structure (section 8) |
| 3 | AI content, SEO, creative studio | AI output is always labelled "AI draft", shown beside the source facts, and needs an explicit approve action. Never styled as verified fact. Provider/cost state uses the status vocabulary |
| 4 | Adaptive customization | Merchants pick from designed variants. No raw CSS/HTML, no free colour that fails contrast (section 8 rules) |
| 5 | Online, offline, inventory, billing together | One order list with a channel column, one stock number. POS (Sell) is a mobile-first, thumb-reachable screen with large targets and no hover dependence |
| 6 | Easy for non-technical merchants | Mobile-first (390 px is the primary test width), plain words, one primary action per screen, preview before publish, string budget +40 percent for Tamil, no jargon in labels |

### Premium and minimal: operating rules

| Rule | Detail |
|---|---|
| Mobile-first | Design 390 px first, then 1440 px. Check 360 px as the narrowest supported width |
| Hierarchy by type and space | Page title 20 px, section 14 px semibold, body 14 px. No heading above 20 px inside the admin |
| Colour is semantic | Neutral by default; navy for the primary action; teal for focus, links and active state; green/amber/red/blue only for status |
| One primary action | One filled navy button per page area. Others are secondary, ghost or menu items |
| Borders over shadows | Flat surfaces with 1 px borders. Shadows only on things that float (popover, dialog, sheet) |
| Text is the last resort | A page is understood from title, layout, icon, data and the primary action. Helper text only where a mistake is costly |
| Honest data | Empty is shown as empty with one next action. No sample numbers, no invented trends |

### What "generic AI dashboard" means, and what we will not do

| It looks like | We will not | Do instead |
|---|---|---|
| Hero banner with gradient and slogan on an operational page | Gradients, blobs, glassmorphism, oversized headings in the admin | Compact header: breadcrumb, title, status, one action |
| Grid of four identical stat cards on every page | Repeat a stat-card row as page filler | Show KPIs only where a decision needs them; one strip, with comparison period and definition; otherwise a table or list |
| Cards inside cards, every thing in a rounded card | Nested cards, pill-shaped everything, heavy shadows | Flat sections, dividers, one card level |
| Paragraph under every title explaining the page | Introductory paragraphs and feature blurbs | Fix the title/icon/layout. Context goes in a tooltip or a link to help |
| Emoji and mixed icon sets | Emoji as icons; a second icon family | `lucide-react` only, via `Icon` in `src/components/icons.tsx`, stroke 1.75, three sizes |
| Fake charts, fake "+12.4% this week" | Any chart or number without a real source | Real count, or "Not measured", or the empty state |
| Tiny desktop table squeezed onto a phone | Horizontal-scroll tables as the mobile design | Table from 768 px; purposeful list rows below |
| Everything coloured | Coloured backgrounds for decoration, rainbow badges | Neutral surface, colour only for state |
| Lorem ipsum, "Welcome back" filler, placeholder links | Placeholder copy or dead links in shipped screens | Real copy or nothing. Dead nav, dead tabs and dead buttons are defects |
| Toggle or filter that does nothing | Decorative controls | Show as unavailable (disabled with reason) or omit |
| Success shown on click | Optimistic "Done" for queued work | Persisted state only (section e) |
| Same layout for list, detail, settings | One template for all | Choose the pattern by task (section g) |

## b. The two surfaces

They share colour semantics, spacing scale, focus behaviour and component logic. They differ in density and personality.

| Aspect | Merchant admin (`/app`) | Customer storefront (`/s/<slug>`, custom domain) |
|---|---|---|
| Job | Operate: scan, compare, decide, correct | Browse, trust, buy |
| Personality | Neutral tool, calm, precise | Brand-led, set by industry pack and merchant brand |
| Density | Compact: 14 px body, 40 px controls on fine pointers, tables | Airy: 16 px body, 44 px controls everywhere, large imagery |
| Type | Sans only (system). Max 20 px headings | Sans body; optional system serif for display (pack decides). Display up to 52 px at 1440 |
| Colour | Navy/graphite/teal tokens (`--color-*`) | Per-store tokens (`--sf-*`) from pack + merchant brand; semantic status colours unchanged |
| Radius | 6 px controls, 8 px cards | Pack decides: 0 to 2 px (Apparel), 12 px (Cosmetics), 8 px (Electronics) |
| Motion | Functional only (120 to 200 ms) | Pack may add subtle image reveal; never autoplay; off under reduced motion |
| Navigation | Sidebar (lg) / bottom nav (mobile) | Header with Shop, search, cart; footer with policy pages |
| Error voice | Plain, states whether data was saved | Plain, shopper-safe, never shows internals |
| Tokens | `--color-navy-*`, `--color-graphite-*`, `--color-accent-*`, semantic | `--sf-*` (EXISTING) plus PROPOSED additions in section c |
| Never | Brand imagery, serif display, promotional banners | Admin chrome, internal ids, merchant-only status words |

## c. Design tokens

### c1. Colour

Contrast was calculated with WCAG 2.x relative luminance; ratios are rounded to two decimals. Text needs 4.5:1, large text and UI boundaries/icons 3:1.

**Neutral and brand (EXISTING unless marked)**

| Token | Value | Use | Status |
|---|---|---|---|
| `navy-950` | `#070f1f` | Pressed primary, dialog scrim base | EXISTING |
| `navy-900` | `#0b1b33` | Primary button, sidebar, page titles | EXISTING |
| `navy-800` | `#12284a` | Primary hover | EXISTING |
| `navy-700` | `#1b3762` | Reserved (charts, rare emphasis) | EXISTING |
| `graphite-900` | `#1f2328` | Body text | EXISTING |
| `graphite-700` | `#3d444d` | Secondary text | EXISTING |
| `graphite-500` | `#656d76` | Meta text, placeholder | EXISTING |
| `graphite-400` | `#848c95` | **Control borders** (inputs, secondary button, checkbox outline) | PROPOSED |
| `graphite-300` | `#c9ced6` | Decorative dividers on dark; never a control border | EXISTING |
| `graphite-200` | `#dfe3e8` | Card and table borders (decorative) | EXISTING |
| `graphite-100` | `#eef1f4` | Hover surface, neutral badge, disabled fill | EXISTING |
| `graphite-50` | `#f7f8fa` | Page background, table header | EXISTING |
| `accent-700` | `#0b6e66` | Links, text on accent tint | EXISTING |
| `accent-600` | `#0f8277` | Focus ring, checkbox, selected border | EXISTING |
| `accent-500` | `#14a394` | Icon on navy only | EXISTING |
| `accent-100` / `accent-50` | `#d6f3ef` / `#eefaf8` | Selected tint | EXISTING |

**Semantic (EXISTING; the 50/700 pairs below are the only approved text pairs)**

| Role | Text/icon `-700` | Tint `-50` | Ratio on tint | Ratio on white |
|---|---|---|---|---|
| Success | `#1a7f37` | `#e9f7ee` | 4.60 | 5.08 |
| Warning | `#8a5a00` | `#fff6e0` | 5.51 | 5.93 |
| Danger | `#b42318` | `#fdecea` | 5.75 | 6.57 |
| Info and in-progress | `#1f5fae` | `#eaf2fd` | 5.63 | 6.35 |

**Verified pairs**

| Foreground on background | Ratio | Verdict |
|---|---|---|
| graphite-900 on white / on graphite-50 | 15.80 / 14.87 | Pass |
| graphite-700 on white / on graphite-100 | 9.85 / 8.69 | Pass |
| graphite-500 on white / graphite-50 / graphite-100 | 5.25 / 4.94 / 4.63 | Pass |
| graphite-500 on graphite-200 | 4.07 | **Fail: never place meta text on graphite-200** (skeleton fill only) |
| white on navy-900 / navy-800 / navy-950 | 17.23 / 14.70 / 19.14 | Pass |
| graphite-300 on navy-900 (sidebar items) | 10.90 | Pass |
| graphite-300 at 70 percent on navy-900 (sidebar group label, `#9098a5`) | 5.92 | Pass |
| white on active sidebar row (`white/10` over navy-900) | 12.97 | Pass |
| accent-700 on white / accent-50 / graphite-50 | 6.11 / 5.72 / 5.75 | Pass |
| accent-600 on white | 4.69 | Pass, borderline: links use accent-700 |
| accent-600 on accent-50 | 4.39 | **Fail as text**; use accent-700 |
| accent-500 on navy-900 | 5.49 | Pass (icon) |
| accent-500 on white | 3.14 | Icons/graphics only, never text |
| white on graphite-300 (EXISTING disabled primary) | 1.58 | Disabled is exempt, but unreadable; PROPOSED disabled style below |
| graphite-300 on white (EXISTING control border) | 1.58 | **Fail** WCAG 1.4.11 (needs 3.0) |
| graphite-400 on white / on graphite-50 (PROPOSED control border) | 3.41 / 3.20 | Pass |
| accent-600 focus ring on graphite-50 | 4.41 | Pass |

**PROPOSED additions**

| Token | Value | Use |
|---|---|---|
| `--color-graphite-400` | `#848c95` | Border of every interactive control (see rows above) |
| `--focus-ring` | `2px solid accent-600`, offset 2 px (white, offset -2 px on `.on-dark`) | EXISTING behaviour in `globals.css`; now a named token |
| `--color-overlay` | `rgba(7,15,31,0.5)` | Drawer/dialog scrim (EXISTING value `bg-navy-950/50`, now named) |
| Disabled button | fill graphite-100, text graphite-500 (5.25 on white; 4.63 on graphite-100), border graphite-200 | Replaces white-on-graphite-300 |
| Danger solid | fill `danger-700`, text white (6.57) | Only inside the confirm dialog's destructive button |

Dark mode: **not planned**. `color-scheme: light` is EXISTING. Do not add dark tokens without a founder decision.

### c2. Type scale (system fonts only, no network fonts)

Stacks (EXISTING): sans `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`; mono `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`; storefront serif `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`.

| Role | Size / line / weight | Where | Status |
|---|---|---|---|
| Page title | 20 / 28 / 600, tracking-tight, navy-900 | `PageHeader` h1 | EXISTING |
| Empty-state title | 16 / 24 / 600 | `EmptyState` | EXISTING |
| Section title | 14 / 20 / 600, navy-900 | `SectionTitle` | EXISTING |
| Field label | 14 / 20 / 500 | `Field` | EXISTING |
| Body | 14 / 20 / 400 | everywhere | EXISTING |
| Meta / table header / badge | 12 / 16 / 400 or 500 | metadata | EXISTING |
| KPI numeral | 20 / 28 / 600, `tabular-nums` | overview strip | EXISTING |
| Control text | 16 / 24 below 768 px; 14 / 20 from 768 px | inputs, selects, textarea | **PROPOSED** (EXISTING is 14 px everywhere; 14 px inputs trigger auto-zoom on iOS Safari) |
| Mono | 12 / 16 | SKU, ids, keys | EXISTING |
| Storefront body | 16 / 24 | storefront text | EXISTING (Tailwind default) |
| Storefront display | `clamp(32px, 6vw, 52px)` / 1.05, weight 400, pack font | hero h1 | PROPOSED (EXISTING is `text-4xl` to `text-6xl`) |
| Storefront section heading | 24 to 30 / 1.2 | `SectionHeading` | EXISTING |

Rules: sentence case everywhere; no ALL CAPS in the admin (storefront eyebrows may use `letter-spacing` caps at 12 px); numbers right-aligned with `tabular-nums`; dates formatted with `formatDateTime(value, store.timezone)`; money with `formatMinor`.

### c3. Spacing, radius, elevation, motion, z-index, breakpoints, targets

| Group | Token / rule | Value | Status |
|---|---|---|---|
| Spacing | Base unit | 4 px (Tailwind scale). Allowed steps: 4, 8, 12, 16, 24, 32, 48, 64 | EXISTING scale; step list PROPOSED |
| Spacing | Page padding / content width | 16 px mobile, 24 px from 640; `max-w-6xl` (72 rem) centred | EXISTING |
| Spacing | Gap inside a form | 16 px between fields, 24 px between groups | PROPOSED (matches shipped forms) |
| Radius | `--radius-card` | 8 px | EXISTING |
| Radius | Controls, badges, chips | 6 px (`rounded-md`) | EXISTING |
| Radius | Dialog, bottom sheet top | 12 px | PROPOSED |
| Radius | Full | Avatar, switch only. No pill chips or pill badges | PROPOSED rule |
| Elevation | e0 | 1 px `graphite-200` border, no shadow | EXISTING |
| Elevation | e1 popover/menu | `0 4px 12px rgba(11,27,51,0.12)` | PROPOSED |
| Elevation | e2 dialog/sheet | `0 12px 32px rgba(11,27,51,0.20)` | PROPOSED |
| Motion | fast | 120 ms: hover, focus, colour | PROPOSED (EXISTING default is Tailwind 150 ms) |
| Motion | base | 200 ms: disclosure chevron, toast in | PROPOSED |
| Motion | slow | 300 ms: drawer, sheet, dialog | PROPOSED |
| Motion | easing | standard `cubic-bezier(0.2, 0, 0, 1)`; exit `cubic-bezier(0.4, 0, 1, 1)` | PROPOSED |
| Motion | reduced motion | `prefers-reduced-motion: reduce` sets animation and transition durations to about 0 and iteration to 1 (EXISTING in `globals.css`). Consequence: spinners stop, so every busy state **must** also carry a text label ("Saving…"). No slide/scale in the reduced path | EXISTING rule, consequence PROPOSED |
| Motion | forbidden | Parallax, autoplay carousels, looping decorative animation, animating layout on page load | PROPOSED |
| z-index | content 0 / sticky header 20 / bottom nav and save bar 30 / drawer, dialog 40 / popover, menu 50 / toast 60 / tooltip 70 | header 20 and drawer 40 EXISTING; the rest PROPOSED |
| Breakpoints (CSS) | `sm` 640, `md` 768 (table vs list), `lg` 1024 (sidebar), `xl` 1280, `2xl` 1536 | EXISTING (Tailwind defaults) |
| Design checkpoints | 360 (narrowest), 390 (primary), 768 (tablet), 1024 (sidebar appears), 1440 (desktop check) | PROPOSED as the mandatory test widths |
| Touch target | Minimum 44 x 44 px for every interactive element on touch and below 768 px. Fine pointer from 768 px may use 40 px (default) and 32 px (compact) | EXISTING (`min-h-11 md:min-h-10`, sm `md:min-h-8`). PROPOSED: key the reduction on `@media (pointer: fine)` instead of width, so touch tablets keep 44 px |
| Inline links | Text links inside prose may be shorter, but a link that is the only action in a row needs a 44 px row | PROPOSED |

## d. Component inventory

States every interactive component must define: default, hover, focus, active, disabled, loading, error. Focus is always the global ring. "EXISTS" cites `src/components/ui.tsx` unless stated.

| Component | States and variants | Mobile behaviour | Exists? |
|---|---|---|---|
| Button | Variants primary, secondary, ghost, danger (outline). States: hover bg step, focus ring, active (PROPOSED: navy-950 / graphite-200), disabled (PROPOSED fill above), loading = `SubmitButton` spinner + `pendingLabel`, `aria-disabled`. Sizes md, sm | Full-width in sticky save bar; 44 px | EXISTS: `Button`, `ButtonLink`, `buttonClass`. Loading lives in `submit-button.tsx` only. Missing: active style, solid-danger variant, `loading` prop on `Button` |
| IconButton | Square 44 px (touch) / 36 px (fine), icon 18 px, accessible name required, tooltip on fine pointer. Variants ghost, secondary | Never icon-only for primary actions | **MISSING**: hand-built in `nav.tsx` (menu, close) and `store-switcher.tsx` |
| Input | 44 px / 40 px, border graphite-400 (PROPOSED), focus border accent-600 + ring, error border danger-700 + `aria-invalid`, disabled fill graphite-100. Types text, search, number (`inputMode`), url | Text 16 px | EXISTS `Input`, `inputClass`. Gaps: border 1.58:1, text 14 px on mobile |
| Select | Same as Input; native `<select>` only (no custom listbox until needed) | Native picker | EXISTS `Select` |
| Textarea | Same as Input, min 4 rows, vertical resize, character counter when `maxLength` set (PROPOSED) | | **MISSING**: `product-form.tsx` assembles `inputClass + py-2` by hand |
| Checkbox / Switch | Checkbox 20 px, accent-600; Switch 44 x 24, `role="switch"`, `aria-checked`, label is part of the 44 px target. Switch only for instant-effect settings; checkbox when a Save follows | Label row at least 44 px | **MISSING**: raw `<input type=checkbox className="h-5 w-5 accent-accent-600">` in `theme-form.tsx`, `settings-form.tsx` |
| Chip | Filter chip: 44 px / 36 px, 6 px radius, selected = navy fill + `aria-current` (links) or `aria-pressed` (buttons). Removable chip has an x button with a name | Horizontal scroll row with snap; no wrap past two lines | **MISSING**: hand-built in `orders/page.tsx`; pills in `products/page.tsx` |
| Badge / StatusBadge | Text + glyph + tone; 12 px; 6 px radius; neutral, info, progress, success, warning, danger. `title` carries the hint | Never truncated; may wrap in cards | EXISTS `StatusBadge` (`status-badge.tsx`). Generic `Badge` MISSING: `template/page.tsx`, `settings/page.tsx`, `onboarding/connect/page.tsx` hand-build "Planned", "Enabled" |
| Card | White, 1 px graphite-200, 8 px radius, no shadow; header row with `SectionTitle`; never nested | Full width, 16 px padding | EXISTS `Card` |
| Table | Header 12 px graphite-500 on graphite-50, sentence case, 12 / 16 px cell padding, numbers right + `tabular-nums`, row hover graphite-50, sortable header = button inside `th` with `aria-sort`, sticky first column only if horizontally scrolled | From 768 px. Below: list rows | EXISTS primitives `TableWrap`, `tableClass`, `theadClass`, `thClass`, `tdClass`. Not used consistently (gap list) |
| List row | 56 px min height, title + meta + badge, amount right, chevron or whole-row link, divider only | The mobile form of every table | **MISSING** as a component: hand-built in `orders/page.tsx`, `products/page.tsx`, `stores-table.tsx` |
| Tabs | Underline tabs for views of one object (`role="tablist"` when client-switched; links with `aria-current="page"` when routed). 44 px | Scroll horizontally; active tab scrolled into view | **MISSING** |
| Modal / Sheet | Dialog: 12 px radius, e2, scrim, focus trap, Escape, return focus, `aria-modal`. Mobile: bottom sheet up to 85 vh, drag handle optional, close button 44 px | Sheet on mobile, centred dialog from 640 | PARTIAL: only `MobileNav` in `nav.tsx` has a correct trap. No generic component |
| Toast / Alert | Alert = inline, persistent (`Alert`, 4 tones, `role=alert` for danger). Toast = transient (4 s, 8 s with action, max 1 visible), bottom on mobile above nav, top-right on desktop, `role="status"`. Failures that need action stay as inline Alert, not toast | Does not cover bottom nav or save bar (z 60, offset) | EXISTS `Alert`. Toast **MISSING** |
| EmptyState | Icon tile 40 px, title 16/24, one line of body, one action; dashed border | Full width | EXISTS `EmptyState` |
| Skeleton / Loading | Skeleton blocks keep final layout; `aria-hidden`; a visible or `sr-only` "Loading" text; skeleton only for >300 ms waits; no indefinite spinner | Same | EXISTS `Skeleton`; used only in `template/loading.tsx` |
| Stepper | Numbered steps; done = check, current = filled navy + `aria-current="step"`, upcoming = outline. Below 640 px: circles + "Step 3 of 7: Design" | Compact form | **MISSING** |
| Breadcrumb | Max 3 levels, truncating middle, last = `aria-current`, links 44 px row on mobile (PROPOSED; EXISTING link is 24 px high) | Collapses to a single "Back to X" link below 640 (PROPOSED) | EXISTS `Breadcrumb` and `PageHeader.breadcrumb`. Three product pages hand-roll their own |
| Pagination | Previous / Next (sm button) + "Showing 26 to 50 of 132", `nav aria-label="Pagination"`; no page-number strips until a list exceeds 20 pages | Previous/Next only | **MISSING**: duplicated in `products/page.tsx`, `orders/page.tsx` |
| Confirm dialog | Title names the object; one sentence of consequence; safe button first and focused; verb on the destructive button; danger-solid; type-to-confirm only for irreversible, data-losing actions (disconnect) | Bottom sheet | **MISSING**: three different patterns (type DISCONNECT in `integration-actions.tsx`, `<details>` in `order-actions.tsx`, archive form in `products/[productId]/page.tsx`) |
| Form field with error | Label above, control, hint **or** error (error replaces hint), error text = icon + message, `aria-describedby`, `role="alert"` on submit. Long forms add an error summary at top (links to fields, focus moved to summary) | Single column | EXISTS `Field` (inline only). Summary **MISSING**. Error currently text-only (no icon) |
| Disclosure | Native `<details>`; 44 px summary | Same | EXISTS `Disclosure` |
| KeyValue / PageHeader / SectionTitle / Logo / Icon / CopyButton | | | EXISTS |

Dead-control rule: every rendered control has a real action, or is disabled with a visible reason. Unbuilt modules are omitted from navigation.

## e. Status language

Source: Visibility of System Status spec section 3 (14 words). Code: `src/lib/status.ts` (`StatusMeta`: label, tone, icon, hint). Colour never stands alone: every badge shows glyph and text.

| # | Status word | Tone | Glyph | Persisted? | Notes |
|---|---|---|---|---|---|
| 1 | Not started | neutral | circle | yes | Show the start action beside it |
| 2 | Ready | info | dot | yes | Prerequisites met; primary action visible |
| 3 | Submitting | progress | spinner | **no** | Lives on the control only (`SubmitButton` pending). Never stored, never a row badge |
| 4 | Queued | info | clock | yes | Say "Queued" or "Waiting to start". Never a check mark |
| 5 | In progress | progress | spinner | yes | Show the real step; percentage only when the backend has a real total |
| 6 | Waiting for external service | progress | external-link (PROPOSED glyph) | yes | Name the service |
| 7 | Completed | success | circle-check | yes | Only from the defined terminal success state; show timestamp |
| 8 | Partially completed | warning | circle-dashed (PROPOSED; EXISTING maps to alert) | yes | List done and failed parts, offer retry |
| 9 | Failed | danger | circle-x | yes | Plain reason, whether data was saved, safe next action |
| 10 | Needs attention | warning | triangle-alert | yes | Link to the exact fix |
| 11 | Paused | neutral | circle-pause | yes | Who paused, how to resume |
| 12 | Cancelled | neutral | ban (PROPOSED; EXISTING uses x) | yes | State whether side effects occurred |
| 13 | Expired | warning | timer-off (PROPOSED) | yes | How to renew |
| 14 | Disconnected | danger | unplug | yes | What stops working, reconnect link |

Domain statuses reuse these tones and glyphs (EXISTING in `status.ts`): integration (not connected, waiting for first event, validating, syncing, connected, action required, degraded, reconnecting, disconnected), store (draft, pending connection, active, paused, archived), operation, event, order (placed to delivered, cancelled), payment (pay on delivery, awaiting payment, paid, payment failed, cancelled, refund recorded). Planned capabilities use neutral + clock + the word "Planned".

**Rules: queued is never shown as success**

1. A success tone (green, check) renders only from a persisted terminal state read from the server. Client request state alone can never produce it.
2. "Accepted", "received", "submitted", "queued", "awaiting provider" render info/progress/warning, never success. Use "Placed", "Queued", "Awaiting payment".
3. Button feedback sequence: label, then pending label ("Saving…") with spinner, then a Saved timestamp only after the server returns. On failure, keep the input and show an inline Alert.
4. Toasts may confirm only completed operations. Queued work gets a persistent status line or task entry.
5. Order and payment are separate badges. A paid state needs a confirmed payment; "Pay on delivery" is info, not success.
6. Data that may be stale shows "Data as of <time>" (EXISTING on the store page).
7. Never invent percentages, ETAs, counts or health. Unmeasured shows "Not measured".
8. A connection is "Connected" only after a verified event. "Authorized" or "key issued" is "Waiting for first event".

## f. Merchant admin information architecture

### f1. Shell

| Element | Desktop (1024 px and up) | Tablet (768 to 1023) | Mobile (below 768) |
|---|---|---|---|
| Primary nav | Fixed navy sidebar, 240 px (EXISTING). Collapsible icon rail PROPOSED | Drawer (EXISTING) | Bottom nav, 7 items max (PROPOSED), "More" sheet for the rest. Drawer retired once built |
| Top bar | 56 px: workspace name, store switcher, notifications (PROPOSED, only when real), account menu (PROPOSED; sign-out currently in sidebar) | Same | Menu or store button left, page title centre/left, primary action right |
| Page header | Breadcrumb, h1, status badge, one primary action + overflow menu | Same | Title + primary action; breadcrumb collapses to a back link |
| Content | `max-w-6xl`, 24 px padding | | 16 px padding, bottom padding for nav |

Bottom-nav items (from [UNIFIED_OPS.md](UNIFIED_OPS.md) section 9): Home, Sell, Orders, Products, Stock, Reports, More. At 390 px each cell is 55 x 56 px (at 360 px, 51 x 56), so every target is at least 44 px. Show only built items; with fewer than 3 built, use the drawer. Sell, Stock, Reports are PROPOSED (not built). Active item: white label, accent-500 icon, `aria-current="page"`; label 11 px (the only place below 12 px, icon-paired; permitted because the label is redundant with the icon name and also exposed via `aria-label`).

### f2. Desktop sidebar: groups, items, roles

Roles EXISTING: owner, admin, manager, staff, analyst ([permissions.ts](../src/server/tenancy/permissions.ts)). Role columns show read access; E = can edit. Items marked `P` are PROPOSED or not built; a nav item is added only when the module ships (no "coming soon").

| Group | Item (merchant label) | Route | Icon | Built? | Owner | Admin | Manager | Staff | Analyst |
|---|---|---|---|---|---|---|---|---|---|
| Workspace | Overview (mobile label: Home) | `/app` | overview | EXISTING | yes | yes | yes | yes | yes |
| Workspace | Stores | `/app/stores` | stores | EXISTING | E | E | read | read | read |
| Commerce | Orders | `/app/stores/[id]/orders` | orders | EXISTING (not in sidebar today) | E | E | E | E | read |
| Commerce | Products | `/app/stores/[id]/products` | products | EXISTING (not in sidebar today) | E | E | E | read | read |
| Commerce | Stock | `.../stock` | inventory | P | E | E | E | read | read |
| Commerce | Sell (POS) | `.../sell` | orders | P | yes | yes | yes | P cashier | no |
| Commerce | Customers | | customers | P | | | | | |
| Online store | Design (today "Storefront": look, home sections, pages) | `.../storefront` | storefront | EXISTING | E | E | E | no | no |
| Online store | Industry setup (today "Template": capabilities, options) | `.../template` | settings | EXISTING | E | E | E | no | no |
| Online store | Brand (profile: voice, colours, claims) | `.../brand` | ai | P (Phase G) | E | E | E | no | no |
| Online store | Domains | `.../domains` | integrations | P (Phase A) | E | E | read | no | no |
| Online store | SEO | `.../seo` | search | P (Phase A) | E | E | E | no | read |
| Online store | Pages and blog | `.../content` | categories | P | E | E | E | no | no |
| Grow | Automations | `/app/automations` | automations | P screens (engine EXISTS) | E | E | read | no | read |
| Grow | AI studio | | ai | P | | | | | |
| Insight | Reports | `/app/reports` | analytics | P | yes | yes | yes | no | yes |
| Connections | Integrations | `/app/integrations` | integrations | P (connect is under Stores today) | E | E | read | read | read |
| Connections | Developer Center | `/app/developers` | developers | EXISTING | yes | yes | yes | yes | yes |
| Administration | Team and access | `/app/team` | team | P | E | E | no | no | no |
| Administration | Billing and usage | `/app/billing` | billing | P | E | no | no | no | no |
| Administration | Settings (checkout, store profile) | `.../settings` | settings | EXISTING (checkout) | E | E | E (read for staff, analyst) | read | read |

Role gating is for visibility only; every action stays server-authorised. A role without access sees the item omitted (not disabled) unless the user may need to know it exists to request access, in which case show the permission-denied screen when they reach it by URL. Domains, SEO and Brand actions (`domain.manage`, `seo.manage`, `brand.manage`) are PROPOSED in [ENHANCEMENT_GAP_ANALYSIS.md](ENHANCEMENT_GAP_ANALYSIS.md); the E/read split above is a recommendation to be fixed when the permission matrix is extended. Roles cashier, inventory and auditor (BL-OPS-04) are planned: cashier sees Sell, Orders; inventory sees Stock, Products; auditor sees Reports read-only.

Store scope: Commerce, Online store and Settings items belong to the **active store**. The top-bar store switcher is the context control; the page header always names the store. Today the sidebar holds only Overview, Stores and Developer Center and every store page is reached from the store detail page (see gap G-03).

"More" sheet on mobile (PROPOSED): store switcher, Online store group, Automations, Integrations, Developer Center, Team, Billing, Settings, Sign out. Order matches the sidebar.

### f3. Naming rules (plain language, Tamil and English readiness)

| Rule | Detail |
|---|---|
| Plain nouns | "Orders", "Products", "Stock", "Design", "Domains". Avoid "Template", "Capabilities", "Entities", "Operations" in merchant labels. Internal names stay in code |
| One term per concept | Store, not shop/site/website, on admin screens; Product, not item/SKU; Order, not transaction. Customer, not user, for shoppers; User only for staff accounts |
| Verb + noun buttons | "Add product", "Save changes", "Connect store", "Publish store". No "Submit", "OK", "Click here" |
| Sentence case | Always. Brand names keep their own case |
| Status words | Only the 14 words (section e) and the domain statuses; no synonyms |
| Length budget | Design every label, button, tab and badge for **+40 percent** length (Tamil strings run longer). Buttons may wrap to two lines on mobile in storefront only; in admin, shorten the English first. Never truncate a status label |
| No baked-in text | No text inside images, SVGs or CSS `content`. Hero text is live HTML over an image. Icons carry no words |
| No concatenated sentences | Never build a sentence from fragments (`"You have " + n + " " + noun`). Use whole-message templates with named placeholders and plural rules (`{count} orders`), so another language can reorder |
| Numbers and dates | Locale formatting through shared helpers (`src/lib/format.ts`, `money.ts`); never hand-format |
| Directionality | Use logical spacing (`ms-`, `me-`, `ps-`, `pe-`) in new code; flex rows must reflow without clipped text |
| Fonts | System stacks only. Tamil renders through the OS font; test with a long Tamil string at 390 px, line height at least 1.5 for Tamil body (PROPOSED) |
| String layer | Key-based string table is BL-OPS-13; until then keep copy in one place per screen, not scattered in JSX conditionals |

## g. Key screen patterns

Every pattern must implement loading, empty, error, success and partial states and a permission-denied path. "390" = single column, 16 px padding, bottom nav; "1440" = sidebar 240 px + content up to 1152 px.

### g1. Dashboard / home

| | 390 px | 1440 px |
|---|---|---|
| Layout | Header (title only). **Needs attention** list first (tap rows, 56 px). Then a single KPI strip scrolling horizontally only if more than 3 values. Then recent orders (5 list rows). Then store list | Title row with "Add store". Strip of at most 4 KPIs on one card with dividers. Two columns: left needs attention + recent orders, right store health and setup checklist |
| Primary action | "Add store" in header (icon + label) | Same |
| Loading | Skeleton rows matching 56 px rows; strip skeleton | Same |
| Empty | No stores: redirect to onboarding (EXISTING). No orders: `EmptyState` "No orders yet" + "Review checkout settings" | Same |
| Error | Inline `Alert` per failed block; other blocks still render | Same |
| Success | n/a (read-only) | |
| Partial | Block shows "Data as of 4:32 pm" and "Not measured" for unmeasured values, never 0 | Same |

KPI rule: only real, defined metrics with the comparison period named; none until the analytics backend exists (STATUS: overview shows no numbers on purpose).

### g2. List with filter and bulk action

| | 390 px | 1440 px |
|---|---|---|
| Layout | Header + "Add" action. Search field (full width), filter chips in a scroll row, count line. List rows with badge. Filters open as a bottom sheet when more than three. Bulk: long-press or "Select" mode shows a sticky action bar above the bottom nav ("3 selected", Archive, More) | Header. One toolbar row: search, status chips, category select, Apply/Clear. Table with checkbox column. Selecting rows replaces the toolbar with "3 selected" + actions. Pagination below |
| Active filters | Shown as removable chips + "Clear all" | Same |
| Loading | Skeleton rows | Skeleton table rows |
| Empty | Two variants: none exist (one next action) vs filtered to nothing ("No products match" + Clear filters) | Same |
| Error | Alert with Retry (only when retry is valid) | Same |
| Success | Toast after bulk action completes ("3 products archived"); partially failed bulk shows "Partially completed" Alert listing failures | Same |
| Rules | Bulk actions exist only if the backend supports them. Row selection never navigates. Back button preserves filters (URL params; EXISTING pattern) | |

### g3. Detail page

| | 390 px | 1440 px |
|---|---|---|
| Layout | Breadcrumb as back link. Title + status badge. Key facts as a 2-column `KeyValue` grid. Sections as flat blocks or `Disclosure`; Tabs (scroll) for 3+ areas. Primary action in header; others in "More" sheet. Activity/history last | Two columns (main 2/3, side 1/3 with status, key facts, activity). Tabs under the header |
| Loading | Skeleton title + blocks | Same |
| Empty section | Inline "No variants yet" + action, not a full-page state | Same |
| Error | Whole-page error boundary (EXISTING `error.tsx`, shows digest) for load failures; inline Alert for action failures | Same |
| Success | Status badge and "Updated <time>" change after the server confirms | Same |
| Partial | Per-section Alert "Some details could not load" with Retry | Same |
| Permission | Read-only view: controls hidden or disabled with reason, header note "Your role can view this" | Same |

### g4. Create / edit form (long form)

| | 390 px | 1440 px |
|---|---|---|
| Layout | Single column, sections with `SectionTitle`; optional sections collapsed in `Disclosure`. **Sticky save bar** (z 30) above the bottom nav: "Cancel" (secondary) + "Save changes" (primary); shows "Unsaved changes" text when dirty. Error summary at top after a failed submit | One column max 42 rem, or two columns (form + side help/preview). Save bar sticks to the bottom of the viewport inside the content area |
| Validation | Inline on blur after first touch; summary on submit; keep all input on failure | Same |
| Loading | Save button shows spinner + "Saving…"; fields stay editable only if safe, otherwise `fieldset disabled` | Same |
| Success | Saved timestamp in the bar; navigate or stay per task; toast only if navigating away | Same |
| Error | Alert + field errors; focus moves to the summary | Same |
| Unsaved changes | Warn on leave and on store switch (spec section 5, 7); not implemented today (G-12) | Same |
| Empty (create) | Sensible defaults; no blank required decisions | Same |

### g5. Wizard: store launch

Steps (PROPOSED; today create store is one form and publish is a checklist): 1 Create store, 2 Select industry, 3 Choose design, 4 Brand, 5 Preview, 6 Domain, 7 Publish.

| | 390 px | 1440 px |
|---|---|---|
| Layout | Compact stepper (circles + "Step 3 of 7: Design"). One decision per screen. Sticky footer: Back (secondary), Continue (primary). Step 3 shows design packs as large swipeable cards; step 5 renders the real preview in an iframe-free route at device width with a "Preview, not live" banner | Stepper across the top (labels visible). Left: step form. Right: live preview panel (from step 3 on) |
| Skippable | Brand and Domain are skippable with a visible "Skip for now" and listed afterwards in the checklist. Industry, Design, Preview, Publish are not skippable | Same |
| Loading | Step transition skeleton; preview loads with its own skeleton | Same |
| Empty | Preview with no products shows the pack's empty storefront with a "Add products" prompt, never fake products | Same |
| Error | Step stays; inline errors; progress is saved per step (server-persisted) so a reload resumes | Same |
| Success | Final screen shows "Published" only after the publish check passes server-side; before that "Ready to publish" (info). Domain step shows DNS status words (Not started, Waiting for external service, Needs attention, Completed) | Same |
| Partial | Publish blocked: lists each failing checklist item with a link | Same |

### g6. Settings page

| | 390 px | 1440 px |
|---|---|---|
| Layout | Grouped sections as a list of rows linking to sub-pages (iOS-style) or `Disclosure`s; each section saves independently with its own button | Left in-page section list (sticky), right form cards. One Save per card |
| Unavailable features | A "Not available yet" block listing planned items, each with a `Planned` badge (EXISTING pattern in checkout settings) | Same |
| Loading / Empty / Error / Success / Partial | As g4. "Reviewed on <date>" style confirmations for review-type settings | Same |
| Permission | Read-only form with note, not a hidden page | Same |

### g7. Empty first-run

| | 390 px | 1440 px |
|---|---|---|
| Layout | `EmptyState`: icon tile, one-line title, one sentence at most, one action. First run of the workspace shows the two equal paths (Create a New Store, Connect Existing Store) as two peer cards of equal size | Same, centred, max 36 rem. Setup checklist as a vertical list of real, derived steps with status badges |
| Rules | No illustrations, no marketing copy, no progress theatre. Checklist items that are not built show "Not available yet" | |

### g8. Error and permission-denied

| Case | Pattern |
|---|---|
| Route error | `error.tsx` (EXISTING): danger Alert "This page could not be loaded. Your data is safe. Reference: <digest>" + "Try again". Never show stack or provider text |
| Not found / other tenant's id | `not-found.tsx` (EXISTING): identical for missing and foreign ids (tenant isolation) |
| Permission denied by role | Full-page `EmptyState`-style panel: title "You do not have access to this", one sentence naming the role requirement ("Ask your workspace owner or an admin to change your role"), action "Back". Status 403 in the server response is not required for UI but the service must still refuse |
| Offline / connection lost | Persistent top banner "You are offline. Changes are not saved." with retry; forms keep input |
| Session expired | Redirect to sign-in with preserved return path; message "Your session expired" |
| Action failure | Inline `Alert` near the control (not toast) with plain cause, whether data was saved, next action |

## h. Storefront design system

Detailed catalogue: [design/storefront-variants.md](design/storefront-variants.md). EXISTING today: 3 colour presets (`classic`, `plum-boutique`, `heritage-rani`), 3 sections (`featured_categories`, `product_grid`, `about_teaser`), one hero layout, one product card, a typographic `PlaceholderTile` where media is not built. BUILT in phases B+C (`/app/stores/[id]/design`, `src/lib/design/`): code-defined packs (Apparel, General retail), 9 section types, hero 6 variants, draft/preview/publish/rollback. The catalogue still lists variants not yet built (hero carousel/mosaic/shades, rail-with-arrows, ingredients, size guide, compare, FAQ); those remain PROPOSED.

### h1. How an industry design pack is structured

A pack is **code-defined, versioned data** (like the Apparel template pack), selected per store, never free-form CSS. It lives beside the template pack and is applied with preview and rollback.

| Part | Content | Constraint |
|---|---|---|
| `tokens` | Colours (`bg, surface, text, muted, primary, onPrimary, accent, accentText, border, controlBorder, annBg, annText`), radius, border weight, density (card gap, section spacing) | Every text/background pair verified at build time: text 4.5:1, control border 3:1. `controlBorder` is PROPOSED (EXISTING `border` is decorative) |
| `type` | Display stack, body stack, scale steps, case and tracking rules | System stacks only |
| `palettes` | 2 to 3 pre-approved palettes per pack plus "match my brand" (derived, contrast-guarded) | Merchant colour cannot bypass the guard |
| `sections` | Allowed section types, allowed variants per type, default order, required sections | Required: header, footer, policy links |
| `heroLayouts` | Allowed hero variants (ids from the catalogue) and the default | Hero text is live HTML, image crop is enforced |
| `productCard` | Card style id, image aspect, swatches/size/spec slots, badge rules | Slots render only when data exists |
| `pdp` | Gallery layout, buy-box layout, info blocks order, mobile sticky bar | Mobile sticky buy bar mandatory |
| `mobile` | Composition per section at 390 px: columns, order, what collapses | |
| `motion` | Level `none` or `subtle`; image reveal on scroll allowed at `subtle` | Off under reduced motion; no autoplay |
| `dataNeeds` | Product attributes the pack reads (Apparel: size, colour, fabric, care, fit) | Pack hides a slot when the attribute is absent; never invents |
| `emptyStates` | Pack copy and layout for no products, no image, sold out | |

Composition: industry, then pack, then sections filled from real catalogue data; sections without data are skipped (the EXISTING `EmptyStorefront` pattern).

### h2. Worked definition: Apparel pack ("Editorial", id `apparel-fashion`)

Pairs with the EXISTING Apparel template pack (size and colour options, fabric / care / fit attributes). Values below are verified (ratios in brackets) and appear rendered in the style guide.

| Part | Definition |
|---|---|
| Personality | Editorial, image-led, quiet. Photography does the selling; UI recedes |
| Tokens | `bg #fbfaf7`, `surface #f1eee8`, `text #14171a` (17.24 on bg), `muted #565a5e` (6.66 on bg, 6.01 on surface), `primary #14171a`, `onPrimary #ffffff` (17.99), `accent #b4532a` (decorative only), `accentText #9a4420` (6.24 on bg, 5.63 on surface), `border #e2ded5` (decorative), `controlBorder #8c8a84` (3.31 on bg), `annBg #14171a`, `annText #fbfaf7` (17.24) |
| Shape | Radius 0 to 2 px, 1 px borders, no shadows, square buttons with 0.04em tracking, 24 to 32 px column gaps |
| Type | Display: system serif (Iowan Old Style / Palatino / Georgia), weight 400, 1.05 line height, `clamp(32px, 6vw, 52px)`. Body: system sans 16/24. Product title 14/20 medium. Eyebrow 12 px caps, tracking 0.14em, `accentText` |
| Spacing | Section padding 32 px mobile, 48 px desktop; image gutters 12 px mobile, 20 px desktop |
| Hero (allowed) | Split editorial (default), full-bleed lookbook, collection trio, stacked mosaic, centered statement (fallback when no image), offer band. Not allowed: spec callout, shade routine |
| Product card | Style `portrait-swatch`: 4:5 image, optional second image on hover (fine pointer only), title, price, colour swatches (max 5 + "+n"), size chips row (sold-out sizes struck through with `aria-label`), "New" tag only when created within a merchant-set window. No star ratings until reviews exist |
| Grid | 2 columns at 390 px, 4 at 1440; 3 at 768 |
| PDP | Gallery: vertical thumbnail rail (desktop), swipe with dots (mobile). Buy box: size selector first (radio group, 44 px), colour second, then add to bag. Info blocks as accordions: Details, Fabric and care, Size guide, Delivery and exchange (only when the merchant published a policy). **Sticky add-to-bag bar on mobile** once the buy box scrolls out of view |
| Filters | Size, colour, category, price; chips on mobile in a bottom sheet |
| Sections (default order) | Announcement, header, hero, featured categories (tiles), product grid (latest), editorial feature (image + text), brand story teaser, size guide band, footer |
| Mobile compositions | Hero image above copy, 4:3 crop; category tiles as 2 x 2; grid 2 columns; header collapses to logo + search + bag; filter sheet; sticky buy bar |
| Motion | Subtle: image fade-in 200 ms. No parallax, no carousel autoplay |
| Data it reads | `size`, `colour` option axes, `fabric`, `care`, `fit` attributes (recorded by the Apparel template, not yet in the product form). Missing data hides the slot |
| Empty/sold-out | "New pieces are on their way" (EXISTING pattern). Sold-out sizes disabled with "Notify me" only when back-in-stock alerts are built; otherwise just disabled |
| Not in this pack | Spec tables, comparison, ingredient lists |

### h3. Cosmetics pack (short; "Clean care", PROPOSED, id `cosmetics-beauty`)

| Part | Definition |
|---|---|
| Personality | Soft, reassuring, ingredient-aware |
| Tokens | `bg #fffaf8`, `surface #f8ece8`, `text #2b1f22` (15.34), `muted #6a5559` (6.64), `primary #8a3b4f` with white (7.45), `accentText #8a3b4f` (7.19), radius 12 px, soft borders, subtle shadow on card hover only |
| Type | Sans display (no serif), weight 600, 28 to 44 px; body 16/26 (looser) |
| Structure differences vs Apparel | 1:1 product image on a tinted tile; large circular **shade swatches** as the primary selector (min 32 px visual, 44 px target); concern/skin-type filter chips; **ingredient highlights** and **how to use** sections; routine bundle (3 products) block; hero shows product on a tint with shade swatches; PDP leads with benefits list, then shades, then ingredients accordion; sticky bar shows selected shade |
| Data it reads | Shade/variant swatch, volume, ingredients, skin type, usage steps. Claims text only from the brand profile's approved claims (Phase G); no efficacy claims invented |

### h4. Electronics pack (short; "Spec-led", PROPOSED, id `electronics-gadgets`)

| Part | Definition |
|---|---|
| Personality | Dense, factual, comparison-first |
| Tokens | `bg #ffffff`, `surface #f2f5f9`, `text #0f1720` (18.05), `muted #4b5766` (7.36), `primary #0b57d0` with white (6.39), radius 8 px, 1 px cool borders, tabular numerals |
| Type | Sans only, 600 titles, 14/20 dense body on cards |
| Structure differences vs Apparel | Left **facet sidebar** (spec filters) on desktop, filter sheet on mobile; product card is a **spec card**: 1:1 image on neutral, title, three key specs as a short list, price, stock line; **compare tray** (up to 4 products) with a spec table; hero is **spec callout** (product with 3 labelled specs); PDP leads with key specs strip, tabs (Overview, Specifications, In the box, Warranty and support), warranty shown only if merchant entered it; mobile sticky bar shows price + Add to cart; spec table becomes stacked key/value rows |
| Data it reads | Spec attributes with units, model number, warranty text, in-the-box list. Missing spec rows are hidden |

### h5. Packs differ structurally, not by colour

| Dimension | Apparel | Cosmetics | Electronics |
|---|---|---|---|
| Card media | 4:5 portrait, second image on hover | 1:1 on tint tile | 1:1 on neutral |
| Primary selector | Size chips, colour dots | Shade swatches (large) | Variant dropdown, spec filter |
| Card body | Title, price, swatches, sizes | Title, price, shade count, concern tag | Title, 3 key specs, price, stock |
| Hero default | Split editorial | Product on tint with shades | Spec callout |
| Distinct sections | Size guide, editorial feature, lookbook | Ingredients, how to use, routine bundle | Comparison table, spec strip, warranty |
| Filters | Size, colour | Concern, skin type, shade | Spec facets, compare |
| PDP info | Accordions | Benefits then ingredients | Spec tabs |
| Density / radius | Airy, 0 to 2 px | Soft, 12 px | Compact, 8 px |

### h6. Section catalogue (summary)

Full table with name, intent, when to use, data needed and mobile behaviour: [design/storefront-variants.md](design/storefront-variants.md). Hero has 12 variants; announcement 3; header 3; category 4; product collection 5; editorial 3; trust/policy 2; plus footer, FAQ, and blocked sections (reviews, newsletter, blog) listed with the dependency that blocks them.

### h7. Controlled customization

| Merchant may change | Locked (protects quality) |
|---|---|
| Choose pack (from the offered list) and a palette within it | Spacing scale, type scale ratios, radius set per pack |
| Upload logo and hero image (crop with focal point; enforced aspect) | Text/background contrast (guard rejects or auto-adjusts a brand colour that fails 4.5:1; the system chooses the on-colour) |
| Hero variant from the pack's allowed list | Touch target minimums, focus ring, `aria-` patterns |
| Show/hide and reorder optional sections; choose variant per section | Required sections (header, footer, policy links, cart, checkout) and checkout layout |
| Edit text within character limits (headline 60, subhead 120, CTA 24) | No raw HTML, CSS, scripts or embeds |
| Pick featured categories/products (real catalogue items only) | Price, stock and availability always come from data; no manual override |
| Announcement text, social links, footer links | Image text overlays (no text baked into images), no autoplay media, no popups on load |
| Font pair from 2 pack-approved system stacks | No network fonts; no more than 2 families |
| Per-section content blocks (e.g. 3 trust points) | Number of sections capped (12 on home) and per-type caps (one hero) |

Every change goes through preview and a versioned apply with rollback (EXISTING for template; PROPOSED for design).

## i. Accessibility rules

Target: WCAG 2.2 AA for admin and storefront.

| Area | Rule |
|---|---|
| Focus ring | 2 px solid `accent-600`, offset 2 px, on every focusable element (EXISTING). On navy: white ring, offset -2 px via `.on-dark` (EXISTING). Storefront: `--sf-primary` ring (EXISTING); where the ring colour has less than 3:1 against its surface use `--sf-text`. Never `outline: none` without a replacement. Focus not obscured by sticky bars: scroll-padding equal to header + save bar height |
| Keyboard order | DOM order = visual order. Skip link "Skip to content" first (PROPOSED; not present). Header, nav, main, footer landmarks. Dialog: focus moves in, trapped, Escape closes, focus returns to trigger (EXISTING in `MobileNav`; reuse for all dialogs). No keyboard traps; no hover-only actions |
| Headings | One `h1` per page (`PageHeader`). `h2` for sections, no skipped levels. `SectionTitle` renders `h2`; `h3` inside |
| Landmarks | `nav aria-label` unique (Main navigation, Breadcrumb, Pagination, Filter by status); `main`; `aside` for sidebar; search forms `role="search"` |
| Forms | Visible `<label>` for every control (placeholder is never the label); required marked with text "(required)" or `required` + text, not colour; hints and errors linked with `aria-describedby` only to rendered ids (EXISTING in `Field`); `aria-invalid`; submit errors: error summary with links, focus moved to it; autocomplete attributes on checkout and account fields |
| Status | Badge = glyph + text; spinner glyph `aria-hidden`; busy region `aria-busy`; result announced in `aria-live="polite"` (EXISTING in `SubmitButton`); errors `role="alert"`; non-urgent `role="status"` |
| Colour not the only signal | Status, selected, error and required each carry text or shape. Active filter chip uses fill plus `aria-current`/`aria-pressed`. Charts need patterns or direct labels plus a text/table alternative |
| Targets | 44 x 44 px minimum on touch; spacing so adjacent targets do not overlap; WCAG 2.5.8 minimum 24 px is **not** our bar |
| Reduced motion | EXISTING global rule; also no autoplay, no parallax; essential state is never conveyed by motion only. Storefront `motion-reduce:transition-none` (EXISTING) |
| Icons | Decorative icons `aria-hidden`; icon-only controls have an accessible name and tooltip; no emoji for meaning |
| Tables | `th scope`, caption or `aria-label`, `aria-sort`; lists on mobile keep the same reading order |
| Zoom and reflow | Usable at 200 percent zoom and 320 px reflow without two-axis scroll; text spacing overrides must not clip |
| Language | `lang` on `html` and on any inline text in another language (Tamil/English readiness) |
| Images | Product images have alt text from the product name (plus colour); decorative images `alt=""`; placeholders are `aria-hidden` (EXISTING) |
| Motion-safe focus | Do not animate the focus ring |
| Test | Keyboard-only pass of each journey; automated axe-style check is **NOT VERIFIED** (not set up in the repo) |

## j. Gap list: existing screens versus this definition

Evidence from reading source (no browser run in this pass, so pixel claims are derived from classes). S2 = breaks a spec requirement or blocks a user group; S3 = inconsistency or polish. Ordered by priority.

| ID | Sev | Where | Issue | Suggested fix |
|---|---|---|---|---|
| G-01 | S2 | `src/components/ui.tsx` `inputClass`; `orders/page.tsx:109`; `orders/[orderId]/order-actions.tsx:71`; `theme-form.tsx:76` | Form controls are 14 px on mobile, so iOS Safari zooms the page on focus | Control text `text-base md:text-sm` in `inputClass`; reuse `inputClass` in the raw inputs |
| G-02 | S2 | `ui.tsx` `inputClass` (`border-graphite-300`), secondary button, `orders/page.tsx:98` chips, `Disclosure`; storefront `commerce/fields.tsx:4` (`border-sf-border`) | Control borders are 1.58:1 (admin) and about 1.2:1 (storefront presets) against the background, below the 3:1 non-text requirement (WCAG 1.4.11); fields are hard to see | Add `graphite-400` (3.41) for admin control borders; add `--sf-control-border` per pack for storefront inputs |
| G-03 | S2 | `src/app/app/nav.tsx` (3 items), `layout.tsx` | Sidebar has only Overview, Stores, Developer Center. Orders, Products, Storefront, Template, Checkout settings are reachable only from buttons on the store detail page (`stores/[storeId]/page.tsx:273-286`); no mobile bottom nav; no store-scoped navigation | Add active-store group (Commerce, Online store) to the sidebar; build the bottom nav and "More" sheet per section f |
| G-04 | S2 | `products/page.tsx:40-45`, `products/new/page.tsx:26`, `products/[productId]/page.tsx:48` | Hand-rolled breadcrumb (text "/" separators, no `aria-current`, 20 px-high links) while other pages use `PageHeader breadcrumb` | Use `PageHeader breadcrumb={...}`; extend `Breadcrumb` with the mobile back link |
| G-05 | S2 | `orders/page.tsx`, `products/page.tsx` | List screens have no route-level loading state; slow queries show a blank wait. (A `loading.tsx` was removed to keep 404 behaviour, see UI_AUDIT) | Use Suspense around the list body with `Skeleton` rows, keeping the store lookup outside so 404 still works |
| G-06 | S2 | `orders/[orderId]/order-actions.tsx:64-77`, `integration-actions.tsx`, `products/[productId]/page.tsx:89` | Three different confirmation patterns for destructive actions; cancel order is a `<details>` that inline-expands, no dialog, no named consequence in the same sentence | Build `ConfirmDialog` (bottom sheet on mobile) and migrate the three |
| G-07 | S2 | `products/page.tsx:98`, `orders/page.tsx:82`, `settings/page.tsx:45`, `template/page.tsx:158`, `storefront/page.tsx:105` ("Store pages" paragraph) | Description paragraphs under titles, counts packed into prose (`${counts.active} active · ...`). Violates directive sections 4 and 7 (one short sentence only if needed) | Counts become status tabs or chips; delete descriptions that restate the title |
| G-08 | S3 | `products/page.tsx:147`, `products/[productId]/page.tsx:151`, `stores/[storeId]/page.tsx:110` | Table headers use `uppercase tracking-wide` or `py-1` raw classes, not `theadClass`/`thClass` (sentence case) | Use the table primitives everywhere |
| G-09 | S3 | `products/page.tsx:222-236` | Category links are `rounded-full ... py-1` pills about 28 px high (under 44 px), pill shape breaks the radius rule | Build `Chip` (44/36 px, 6 px radius); use it here and for order status filters |
| G-10 | S3 | `orders/page.tsx:90-107` | Status filter is a link row styled like buttons, no tab semantics, 36 px at `md` on touch tablets | `Tabs` component; target keyed on `pointer: coarse` |
| G-11 | S3 | `products/page.tsx:210-218`, `orders/page.tsx:176-186` | Two different pagination implementations (button size, wording "Showing a-b of n" vs "page x of y"); no `nav` landmark | One `Pagination` component |
| G-12 | S3 | `product-form.tsx`, `theme-form.tsx`, `settings-form.tsx` | No unsaved-changes warning (spec sections 5, 7); no sticky save bar on long forms; no error summary | `FormShell` with dirty tracking, sticky save bar, summary |
| G-13 | S3 | `template/page.tsx:34-46`, `settings/page.tsx:87`, `settings-form.tsx:56`, `onboarding/connect/page.tsx:39` | Hand-built badges (`rounded border px-1.5 py-0.5`) differ from `StatusBadge` (`rounded-md border px-2`) | `Badge` primitive; "Planned" as a status meta |
| G-14 | S3 | `src/lib/status.ts` (`partially_completed`, `cancelled`, `archived`) | Partial uses the same alert glyph as Needs attention; Cancelled/Archived use the same x shape as Failed, distinguished by tone only | Glyphs per section e; add to `statusRegistry` |
| G-15 | S3 | `ui.tsx` `variants.primary` | Disabled primary is white on graphite-300 (1.58:1) | Disabled style: graphite-100 fill, graphite-500 text |
| G-16 | S3 | `nav.tsx:44` (`lg:min-h-9`), `store-switcher.tsx:68,88`, `layout.tsx:35`, `ui.tsx` button `md:min-h-10/8` | Touch devices at 768 px and above (tablets, iPad landscape sidebar) get 32 to 40 px targets | Reduce heights only under `@media (pointer: fine)` |
| G-17 | S3 | `stores/[storeId]/page.tsx:236-246` | Inline "Open" text links are about 20 px high and the only action in the row | Make the whole row a 44 px link, as in `app/page.tsx` attention list |
| G-18 | S3 | `ui.tsx` `Field` | Error text has no icon (text only), no error summary; shape cue missing for colour-only red | Prefix alert icon; add `ErrorSummary` |
| G-19 | S2 | `src/components/storefront/*` | PARTLY FIXED (phases B+C): homepage design engine with Apparel and General packs, 9 section types, hero 6 variants, lettered panel shown on mobile. Still open: no sticky add-to-cart bar on mobile PDP; no filters on shop page; storefront inputs use decorative borders; legacy home page until a design is published | Remaining items of the design engine build |
| G-20 | S3 | `src/app/app/layout.tsx` | Account controls (name, email, sign-out) live inside the sidebar; mobile drawer is the only access; no top-bar account menu; no skip link anywhere | Account menu in top bar; skip-to-content link |
| G-21 | S3 | `ui.tsx` `Skeleton`, `animate-pulse` | Under reduced motion the pulse stops and nothing says "loading" | Pair every skeleton block with visible/`sr-only` "Loading" text |
| G-22 | S3 | `ui.tsx` `PageHeader` | `eyebrow` slot used on the store detail page for platform label; keeps long header; `description` slot invites G-07 | Deprecate `description` for operational pages; move platform label into a meta line |

## l. Visual system v2 (2026-12, SHIPPED)

Founder feedback: the UI felt basic; it must feel like a corporate, global platform in the spirit of Apple HIG and Material 3 (principles only; no copied designs, fonts or assets). Everything below is EXISTING in code. Where it differs from sections c, d and f above, this section wins.

### l1. Tokens (`src/app/globals.css`)

| Group | Tokens | Notes |
|---|---|---|
| Type stacks | `--font-sans` (-apple-system / SF Pro, Segoe UI Variable, system-ui, Roboto, Inter), `--font-display`, `--font-mono` | System fonts only, no download |
| Type scale | `text-display` (clamp 40 to 76 px, -0.035em), `text-headline` (clamp 28 to 42 px), `text-title-lg` (24/32), `text-title` (17/24), `text-label` (12/16) | Large sizes use tight tracking; app page titles 24 px mobile, 28 px from `sm` |
| Neutral | added `graphite-600 #4f5761`, `graphite-150 #eaedf1`; `graphite-200/100/50` slightly cooler; `canvas #f6f7f9`, `surface #fff` | Names unchanged (backward compatible) |
| Semantic | added `success/warning/danger/info-100`, `danger-600` | Text pairs still the 700-on-50 pairs (section c1) |
| Radius | `--radius-control` 8, `--radius-card` 12, `--radius-dialog` 16, `--radius-panel` 24 | Pills allowed for badges, chips, avatars, tab indicators |
| Elevation | `shadow-e1` (resting card), `e2` (raised/hover), `e3` (popover), `e4` (dialog/sheet) | Low-opacity navy, layered |
| Motion | `ease-standard`, `ease-exit`, `--duration-fast/base/slow` 150/200/250 ms; `animate-fade-in`, `animate-rise-in`, `animate-slide-in` | Reduced motion: global override sets durations to ~0 |
| Utilities | `tabular` (tabular figures), `scrollbar-none` | Money, counts, metrics use `tabular` |

### l2. Components (`src/components/ui.tsx`, all old exports and props kept)

Restyled: `Button`/`ButtonLink`/`buttonClass` (variants primary, secondary, ghost, danger, plus new `danger-solid`, `accent`; size `lg`; press scale; readable disabled state, closes G-15), `Card` (12 px, e1), `SectionTitle` (icon tile), `PageHeader` (new `meta` slot), `Breadcrumb`, `Field` (error icon, closes G-18 inline part), `inputClass`/`Input`/`Select` (graphite-400 border, soft focus ring, 16 px on phones: G-01, G-02), `Alert` (leading icon), `EmptyState`, `Disclosure`, table classes (sentence case, row hover), `Skeleton`, `Logo`, `StatusBadge` (pill).

New: `IconButton`, `CardHeader`, `CardBody`, `CardFooter`, `Section`, `Toolbar`, `Tabs` (routed, `aria-current`), `SegmentedControl`, `Chip`, `Textarea`, `Switch` (`role="switch"` checkbox), `Badge`, `StatTile` + `StatGroup` (null value shows "Not measured", never a fake zero), `Progress` (real totals only), `Stepper`, `DataTable` (table from `md`, stacked list below), `ListRow`, `SkeletonList`, `PageSkeleton` (with `role=status` "Loading" text: G-05, G-21), `StickyActions` (form action bar pinned above the tab bar on phones), `LogoMark`. `src/components/confirm-dialog.tsx`: `ConfirmDialog` on native `<dialog>` (bottom sheet on phones, Cancel first and focused, confirm action passed in as children: G-06 component; the three existing confirm flows are not migrated yet). Home and `/pricing` use the shared public frame `MarketingShell` (`SiteHeader`, `SiteFooter`, `SkipLink`) from `src/components/marketing/`; the header is translucent with backdrop blur.

### l3. Shell

| Element | Behaviour |
|---|---|
| Desktop (lg+) | Light sidebar 256 px, collapsible to a 72 px icon rail (`dtz_sidebar` UI-only cookie, read on the server so no flash). Groups: Workspace (Overview, Assistant, Stores, Usage and Team by role), the store in context (from URL, else active store: Store overview, Dashboard, Connection for WooCommerce, and for native stores Products, Orders, Storefront, Homepage design, Template, Brand profile, Domains, Search settings, Checkout settings), Connections (Developer Center). Active item: tint + accent bar + `aria-current`. Account block (initials, name, email, Sign out) at the bottom. Closes G-03 |
| Top bar | Sticky, translucent; menu button (below lg), rail toggle (lg), workspace name, "Ask Assistant" (md+), store switcher (popover, e3). Phones show a compact section title instead of the workspace name |
| Phones (below md) | Tab bar 64 px + safe-area inset: Home, Orders (or Stores), raised centre Assistant (`AssistantTabButton`, links to `/app/assistant`), Products (or Store / Developers), More. More opens a bottom sheet (native `<dialog>`) with every other destination grouped like settings lists. The menu-button drawer stays for keyboard/e2e parity |
| Skip link | "Skip to content" to `#main` in the merchant and platform shells (G-20 partly) |
| Platform console | Same tokens, dark navy-950 slim header with Staff badge and underline tabs, wider 1280 px content (denser operator view) |
| Install | `src/app/manifest.ts`, `icon.svg`, `apple-icon.png`, `public/icons/*` (brand mark, generated locally), `viewport-fit=cover`. No service worker, no offline claim |

### l4. Marketing and auth

Home: centred hero with the exact line "Commerce, Connected.", the two journeys as the primary choice, a schematic of the shared foundation (labels only, no numbers), capabilities labelled Available / Early version / Planned from docs/STATUS.md, how-it-works steps, principles, closing call to action, footer. No logos, customers, testimonials, metrics, certifications or uptime claims. Pricing keeps its honest empty state and currency logic. Auth: centred 24 px-radius card on a soft canvas.

### l5. Gaps closed or changed

| Gap | State |
|---|---|
| G-01, G-02, G-03, G-04, G-08, G-15 | Closed |
| G-05, G-06 | Reusable pieces built (`SkeletonList`/`PageSkeleton`, `ConfirmDialog`); adoption on orders/products/integration pages still open |
| G-09 | Category links now 44/36 px chips (pill shape now allowed) |
| G-12 | `StickyActions` used on create-store and product forms; dirty-state warning and error summary still open |
| G-18 | Inline error icon done; error summary open |
| G-20 | Skip link and account block done; top-bar account menu not built |
| G-21 | Closed for the new skeleton components |

### l6. Guidance applied (bounded research, 3 searches)

| Source | Applied |
|---|---|
| Apple HIG, Tab bars (developer.apple.com/design/human-interface-guidelines/tab-bars) | Few tabs, always labelled, overflow into "More" rather than squeezing; six is the ceiling, we use five |
| Android / Material 3 navigation bar (developer.android.com/develop/ui/compose/components/navigation-bar) | Three to five equally important destinations on compact widths; drawer for the rest; rail/sidebar on large screens |
| Material bottom sheets (material.io/components/sheets-bottom), NN/g "Bottom sheets" | Modal sheet with scrim for secondary destinations/actions instead of menus; dismiss with Escape/back and scrim tap; never stack sheets |

Open: bottom-sheet filters on mobile list pages, optimistic list updates, view transitions, `Tabs` adoption on orders, Tamil copy checks.

## k. Definition of Done: UI changes

A UI change is done only when every line is true or marked `NOT VERIFIED: <reason>` (CLAUDE.md Definition of Done applies as well).

| # | Check | Evidence |
|---|---|---|
| 1 | Uses shared components and tokens; no new one-off colour, radius, spacing or icon; new pattern added to section d first | Diff review |
| 2 | Screenshots at **390 px** and **1440 px** of default, loading, empty, error, success and partial states (and 360 px if the layout changed) | Saved to scratch, referenced in the report; not committed |
| 3 | No horizontal overflow at 360, 390, 768, 1024, 1440 (except intentional scroll regions) | Playwright `scrollWidth <= clientWidth` result |
| 4 | Keyboard pass: tab order, visible focus on every control, Escape/Enter/Space behave, focus returns after dialogs | Written pass/fail |
| 5 | Touch targets at least 44 px on touch widths | Measured in Playwright |
| 6 | Status words and glyphs match section e; nothing shows success for queued work | Review against the table |
| 7 | Contrast of any new colour pair calculated (4.5 text, 3.0 UI) | Numbers in the PR |
| 8 | Copy review: sentence case, verb + noun buttons, no intro paragraph unless needed, no concatenated sentences, labels fit +40 percent length, no text in images | Checklist |
| 9 | No dead control, fake metric, placeholder link or lorem; unbuilt features shown as unavailable | Review |
| 10 | Permission-denied and read-only roles tried (analyst, staff) | Notes |
| 11 | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` pass; `npm run test:e2e` if a journey changed | Paste summary lines |
| 12 | Fresh reviewer and bug-hunter pass done (not the author) | Names/ids |
| 13 | Docs updated (`docs/BACKLOG.md`, `docs/STATUS.md`, this file if a pattern changed) | Diff |

## Open decisions (recorded, not blocking this document)

| ID | Question | Recommendation |
|---|---|---|
| DD-01 | Merchant label "Overview" vs "Home" | Use "Home" on both once the shell is rebuilt; update e2e selectors in the same change |
| DD-02 | Rename "Template" to "Industry setup" and "Storefront" to "Design" in merchant UI | Yes, labels only; routes unchanged |
| DD-03 | Is a dark theme wanted? | No for now (rule: no dark tokens without approval) |
| DD-04 | Notifications and global search in the top bar | Only when backed by real data (spec section 13) |

## Not verified in this pass

| Item | Reason |
|---|---|
| Rendering of current app screens at 390 and 1440 px | Design pass read source only; the live app was not launched. Gap list is from code |
| Automated accessibility scan (axe) | Not installed in the repo |
| Screen-reader behaviour | Not tested |
| Tamil rendering | No Tamil strings exist yet; the +40 percent budget is a planning rule |

## m. Visual system v3 (2026-12): "a shop that is alive"

Founder direction: creative on every page, small animations everywhere, energy of the best Indian quick-commerce apps
(patterns studied, nothing copied: tile grids, one colour per area, bold numbers, bottom sheets, sticky cart bars,
instant tap feedback). v3 overrides older "restrained, one accent" rules in this file where they conflict.

| Piece | Rule |
|---|---|
| Hue per area | `src/lib/page-look.ts` maps every admin path to one hue + one scene. `hue-*` on a parent, then `bg-hue-soft` (surface), `bg-hue` (shapes), `text-hue-ink` (text, AA). Never text in `hue`. Status colours stay semantic, never a hue |
| Scenes | `src/components/art.tsx`: original geometric SVG, one looping movement, `aria-hidden`, no text and no number |
| Page header | `PageHeader` renders the coloured band by itself. One per page |
| Numbers | `StatGroup`/`StatTile`: coloured tiles, 2 across on phones |
| Entry | Page rises once (`template.tsx`); grids use `stagger`; below-the-fold blocks use `reveal` |
| Touch | Buttons, tiles and cards spring on press (`ease-spring`, `active:scale-95`) |
| Auth | Navy stage, connected scenes and the shop buddy: looks at the field, closes its shutter while a password is typed |
| Phones | Full-width controls, horizontal chip rows, bottom sheets, primary action in thumb reach |
| Never | Invented numbers, copied brand assets, motion that delays a task, motion under reduced-motion, loops on data |
