# UI audit and improvement order

Scope: existing screens only (Visual Quality directive section 11-13). Evidence: Playwright renders at 1440, 768 and 390 px
(`scripts/ui-shots.mjs`; before/after images are kept locally in `screenshots-ui/`, which is gitignored).

## Findings (before)

| Area | Finding |
| --- | --- |
| Shell | Sidebar was text-only (no icons), one flat "Workspace" group. Page titles `text-2xl`, all-caps eyebrows and labels. |
| Icons | Hand-drawn inline SVGs in `status-badge.tsx`, `submit-button.tsx`, `nav.tsx` and the store switcher: three styles, three sizes. |
| Text density | Every page opened with a paragraph (Overview, Stores, Developer Center, Connect, Create). Store detail repeated the status hint, a "Capabilities" row and "Available in a later release" four times. Connect page carried a three-bullet explainer inside the form. |
| Generic patterns | Cards inside cards (connection health), the same store list on Overview and Stores, stat-less "Welcome" header, pill badges everywhere. |
| Data views | Stores list was a table (good) but overflowed horizontally on mobile; events table scrolled horizontally on mobile; developer responses were a definition list, event names a one-per-line list. |
| Dead or misleading controls | "Step 1 of 5" label on Create store implied a stepper that does not exist. No fake nav items were present (good). |
| Bug: dates | `formatDateTime` threw (`timeStyle` + `timeZoneName` is invalid) and always fell back to a raw ISO string such as `2026-12-13T01:49:49.661Z`. |
| Bug: time zone | `Intl.supportedValuesOf("timeZone")` omits `Asia/Kolkata`, so the Create store select silently fell back to its first option and stored `Africa/Abidjan`. |
| Interaction | Store switcher was a `<details>` that stayed open after selecting or navigating and ignored Escape. Mobile drawer had no focus trap and left the page focusable behind it. `Input` always set `aria-describedby` to an id that was often not rendered. Credentials test command was built with an empty origin on server render. |
| Responsive / a11y | Controls were 36-40 px tall (below 44 px touch target); drawer close was a full-screen button with no visible control; focus ring on the navy sidebar was low contrast; `Select`/`Input` hints were the only cue for some required inputs. |
| States | No route-level skeleton; not-found and error boundaries used long paragraphs. |

## Improvement order

1. Foundation: one icon module, tokens (8 px card radius, sentence-case labels), button/input/badge sizes, `PageHeader` with breadcrumb, `Disclosure`, table and skeleton primitives.
2. App shell: icon sidebar grouped by task (existing modules only), accessible drawer, store switcher.
3. Stores list and Overview (table on md+, list on mobile; real counts only).
4. Store detail (connected, then native): flat sections, tables for keys and events.
5. Developer Center: copyable sample, responses table, rules in an expander.
6. Onboarding (choice, create, connect) and credentials panel.
7. Marketing home and auth: icons, fewer words.

## Remaining gaps (not changed, with reason)

- Developer Center is still the densest screen: it is reference documentation, so the sample, response table and event names are the content. Rules are collapsed.
- The shell store list is rendered by the layout and is stale after the first store is created through a server action until the next full load (the action lives in `src/server`, out of scope).
- Modules without implementations (products, orders, customers, automations, AI, billing, team, settings) have no nav entry by design; they appear when they ship.
- Global search, notifications and account menu from the UI spec are not implemented in the product and are not faked.
- A route-level `loading.tsx` was tried and removed: it makes missing/foreign store URLs answer 200 instead of 404, which the tenant-isolation e2e test asserts. `Skeleton` stays available for component-level loading.
