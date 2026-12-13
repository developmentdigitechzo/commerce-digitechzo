**PRODUCT VISUAL QUALITY  
& ANTI-VIBE-CODING DIRECTIVE**

*Initial execution command for Claude Code*

**DigiTechzo Commerce — Premium, purposeful, product-led interface**

# 1. Purpose of this directive

This document establishes the product experience and visual-quality
standards for DigiTechzo Commerce. The platform is being developed with
AI-assisted coding tools, including Claude Code. The implementation must
not look or feel like an AI-generated prototype, generic dashboard
template, prompt-built demo, or “vibe-coded” application. It must feel
like a carefully designed, professionally engineered, production-grade
commerce SaaS product.

The interface must communicate product capability through clear
information architecture, purposeful visual hierarchy, recognisable
icons, meaningful controls, well-designed data views and concise
microcopy. It must not rely on large amounts of explanatory text to make
every screen understandable.

# 2. Scope boundary — do not change the product architecture

- This is a UI/UX, interaction design, visual language and frontend
  quality directive only.

- Do not redesign, replace, reinterpret or introduce a new system
  architecture, backend architecture, database schema, tenancy model,
  integration architecture, AI architecture or deployment strategy
  because of this document.

- Do not change the approved product scope, business logic, domain
  boundaries, security model, infrastructure constraints or
  implementation sequence defined in the other project documents.

- Do not create a second design system that conflicts with existing
  project specifications. First inspect the repository and all supplied
  product/UI documents; extend and consistently apply the approved
  direction.

- If a visual requirement appears to conflict with a functional,
  security, accessibility or architecture requirement, preserve the
  latter and report the conflict rather than silently changing it.

- Do not begin a broad rewrite. Improve the interface incrementally,
  screen by screen, using the existing stack and project conventions.

# 3. Core experience principles

- **Product-first, not text-first —** Users should understand the
  purpose of a page from its title, layout, iconography, data and
  primary actions. Explanatory text is supporting material, not the main
  interface.

- **Visual clarity over decoration —** Every visual element must help
  users identify, understand, compare, navigate or act. Avoid decorative
  clutter, random gradients, excessive cards and unnecessary visual
  effects.

- **Feature recognition at a glance —** Use consistent, meaningful icons
  and familiar visual patterns so that users can recognise products,
  orders, inventory, customers, campaigns, automations, integrations and
  analytics quickly.

- **Progressive disclosure —** Show the most important information
  first. Place advanced settings, technical details, optional
  explanations and less-used actions behind tabs, expandable sections,
  drawers or contextual menus.

- **Operational confidence —** The interface must feel reliable and
  precise. Statuses, totals, dates, activity, validation, errors and
  action outcomes must be clear and truthful.

- **Consistent interaction language —** The same type of action, status,
  control and navigation pattern must behave and look consistently
  throughout the platform.

- **Responsive by design —** Desktop, tablet and mobile must each have
  intentional layouts. Do not simply shrink a desktop screen onto a
  phone.

# 4. Anti-vibe-coding quality rules

- Do not generate generic SaaS screens that look like an unmodified
  admin template.

- Do not use the same repetitive grid of identical cards on every page.
  Choose the layout that suits the task and data.

- Do not fill empty space with paragraphs, feature explanations,
  slogans, placeholder text or unnecessary helper copy.

- Do not create oversized headings, giant empty hero areas or decorative
  sections inside operational screens.

- Do not add emojis as a substitute for a coherent icon system.

- Do not mix unrelated icon families, stroke weights, sizes or visual
  styles. Use one consistent, production-quality icon library already
  available in the project; if none exists, recommend one and wait for
  approval before adding a dependency if the project rules require
  approval.

- Do not use icons that are merely decorative or ambiguous. Pair an icon
  with a concise label when the meaning is not universally clear.

- Do not use excessive borders, shadows, rounded cards, pills,
  gradients, glassmorphism, animation or hover effects.

- Do not display fake metrics, fake charts, fake activity, fake customer
  records, fake testimonials, fake integration states or invented
  operational data in production screens.

- Do not use lorem ipsum or repetitive placeholder copy in completed
  product screens. Use realistic sample data only in clearly identified
  demo/seed environments.

- Do not leave dead buttons, non-functional dropdowns, decorative
  filters, fake toggles, non-working tabs or controls that imply an
  action that does not exist.

- Do not show success before the underlying operation has actually
  completed. Preserve the approved system-status rules.

- Do not expose raw technical errors, stack traces, provider payloads or
  internal identifiers to ordinary merchant users.

- Do not add explanatory text to compensate for unclear design. Fix the
  hierarchy, labels, icons, grouping or interaction instead.

- Do not allow AI-generated code to introduce inconsistent spacing,
  typography, naming, component patterns or interaction behaviour across
  screens.

# 5. Visual language and design direction

Use the approved premium, minimal, product-led SaaS direction already
established for DigiTechzo Commerce. The visual identity should feel
calm, confident, modern and operationally precise—not playful, noisy or
agency-like.

- Use the established deep-navy, white and graphite foundation with
  restrained accent colours. Follow existing approved brand tokens where
  defined.

- Use a disciplined typography scale with clear differences between page
  title, section title, field label, body text, metadata and numeric
  values.

- Use whitespace to group related information and create hierarchy; do
  not use whitespace to create oversized empty areas.

- Use a consistent spacing scale, alignment grid, control height, border
  radius and elevation system.

- Use colour semantically and sparingly: neutral for ordinary
  information, clear success/warning/error states, and accent colour for
  primary actions or important focus.

- Maintain sufficient contrast and visible keyboard focus. Never rely on
  colour alone to communicate status.

- Use charts only when they reveal a meaningful trend, comparison or
  distribution. Label axes, units, date ranges and empty states clearly.

- Use tables for dense operational records where comparison, sorting,
  filtering and bulk actions matter. Avoid converting every data set
  into cards.

# 6. Iconography and feature recognition

Iconography is a core navigation and recognition system, not decoration.
A merchant should be able to scan the navigation and identify major
capabilities without reading long descriptions.

| Capability              | Suggested semantic icon name |
|-------------------------|------------------------------|
| Overview / dashboard    | layout-dashboard             |
| Stores / storefront     | store                        |
| Products / catalogue    | package                      |
| Categories              | folders                      |
| Orders                  | shopping-bag                 |
| Customers               | users                        |
| Inventory               | boxes                        |
| Shipping / fulfilment   | truck                        |
| Discounts / promotions  | tag                          |
| Automations / workflows | workflow                     |
| Messages / campaigns    | send                         |
| Audience / segments     | users-round                  |
| Analytics / reports     | chart-no-axes-combined       |
| AI / intelligence       | sparkles                     |
| Integrations            | plug                         |
| Developer tools / API   | code                         |
| Team / access           | shield-check                 |
| Billing / usage         | credit-card                  |
| Settings                | settings                     |

The icon names above are semantic examples, not a mandate to install a
particular library. Map them to the project's existing icon package. Use
one consistent size and stroke treatment. Sidebar items should normally
show icon + short label. Use icon-only controls only when the icon is
universally recognisable and the control has an accessible name and
tooltip.

# 7. Text-density and microcopy standards

- Keep page introductions to one short sentence only when context is
  genuinely needed. Many operational pages need no introduction.

- Prefer concise labels: “Add product”, “Create discount”, “Connect
  store”, “View order”, “Run test”. Avoid sentence-length button labels.

- Use short helper text only where a user could otherwise make a
  consequential mistake or misunderstand a field.

- Use field labels above or beside controls; do not use placeholder text
  as the only label.

- Show detailed explanations in contextual help, tooltips, info panels
  or documentation links—not as large paragraphs in the main workflow.

- Use concise empty states: state what is missing and provide one clear
  next action. Avoid marketing copy inside empty states.

- Use compact status labels such as Draft, Active, Paused, Failed,
  Connected and Needs attention, with consistent semantic colours.

- Use numbers, dates, totals, progress indicators, charts and structured
  metadata instead of prose when those formats communicate the
  information better.

- Use sentence case consistently. Avoid unnecessary ALL CAPS, verbose
  labels and repeated explanations.

- Keep onboarding educational but brief, step-based and skippable where
  safe. Do not turn every dashboard page into a tutorial.

# 8. Screen composition and component standards

## Application shell

- Keep the global shell consistent: sidebar, top bar, active
  workspace/store context, page content and contextual actions.

- Use a clear active navigation state. Group navigation by user
  task/domain, not by implementation team or internal code module.

- Keep global search, notifications, account controls and store
  switching in predictable locations.

## Page header

- Use a compact page header with a clear title, optional breadcrumb,
  concise context where necessary and one primary action.

- Place secondary actions in a menu or toolbar. Do not crowd the header
  with every possible action.

## Data tables

- Prioritise scanability: readable columns, aligned numeric values,
  concise status indicators, clear row actions and useful
  empty/loading/error states.

- Support search, filtering, sorting, pagination and bulk actions only
  where the underlying functionality exists.

- Keep column density appropriate to the screen; on mobile, use a
  purposeful compact list/detail pattern rather than a tiny desktop
  table.

## Forms and editors

- Group fields into logical sections. Use sensible defaults, inline
  validation and clear required/optional states.

- Keep destructive or financially consequential actions visually
  distinct and require the approved confirmation/permission flow.

- Use drawers or focused sub-pages for complex editing rather than
  excessively long, uninterrupted forms.

## Dashboards and analytics

- Show a small set of meaningful KPIs with comparison period and
  definitions where needed.

- Prioritise trends, exceptions and next actions over decorative charts.

- Never fabricate chart values or show a chart when there is
  insufficient real data; show an honest empty state instead.

## Automation builder

- Represent workflows visually as connected steps: trigger, conditions,
  delay, action and stop conditions.

- Make the current step, validation state, execution status and next
  action obvious.

- Use concise node labels and configuration panels. Do not replace a
  visual workflow with a long wall of explanatory text.

## Integration screens

- Use recognisable provider identity only where legally and technically
  appropriate. Clearly show connection state, permissions/scopes, last
  sync and actionable errors.

- Separate Connect, Configure, Test, Sync and Disconnect actions. Do not
  imply a connection is active until verified.

# 9. Interaction, feedback and motion

- Every visible control must have a real, defined action or be clearly
  disabled/unavailable.

- Provide immediate interaction feedback for clicks, form validation,
  loading and selection, while preserving truthful backend job states.

- Use skeletons for content loading where useful; avoid flashing blank
  layouts or indefinite spinners.

- Use confirmations for destructive or consequential actions.
  Confirmations must state what will happen in plain language.

- Use toast notifications for brief outcomes; use persistent inline
  status for important ongoing or failed processes.

- Keep animation subtle and purposeful: transitions should clarify state
  changes, not entertain or slow down work.

- Respect reduced-motion preferences and support keyboard navigation.

# 10. Responsive and accessibility requirements

- Design mobile layouts intentionally: prioritise core tasks, use
  compact navigation patterns, stack content logically and keep primary
  actions reachable.

- Ensure controls have practical touch targets, readable text and
  adequate spacing.

- Prevent horizontal overflow except in intentionally scrollable data
  regions.

- Support keyboard-only operation, visible focus, semantic headings,
  labelled form controls and screen-reader-friendly icon buttons.

- Use accessible contrast and status text; never communicate meaning
  through colour or icon alone.

- Test representative workflows at desktop, tablet and mobile
  breakpoints.

# 11. Implementation rules for Claude Code

1.  Before changing UI code, inspect the current repository, framework,
    component library, styles, routing, existing design tokens and the
    supplied UI/navigation specification.

2.  Create a concise UI quality audit: identify inconsistent patterns,
    text-heavy screens, generic template patterns, unclear icons, dead
    controls, responsive defects and accessibility gaps.

3.  Do not assume the app stack or install new dependencies without
    checking the repository and existing project instructions.

4.  Build or refine a small, reusable design system aligned with
    existing project conventions: tokens, typography, spacing, buttons,
    inputs, badges, tables, dialogs, drawers, navigation and feedback
    components.

5.  Reuse shared components. Do not independently reinvent the same
    component on each page.

6.  Keep component APIs and naming consistent. Avoid giant single-file
    components, duplicated styling, arbitrary one-off values and
    unnecessary abstractions.

7.  Implement in small, reviewable increments. After each screen or
    component group, run the available lint, type-check, tests and build
    commands.

8.  Inspect actual rendered screens at supported breakpoints using
    available browser/test tooling. Do not judge visual quality from
    source code alone.

9.  Use real application data and existing APIs. If a feature is not
    implemented, represent it as unavailable or planned—not as a fake
    working control.

10. Preserve existing API contracts, data models, permission checks,
    tenant scoping and business logic. UI changes must not weaken
    server-side enforcement.

11. Document any missing assets, unavailable components, blocked
    functionality or dependency approval needed. Do not silently invent
    substitutes.

# 12. Required review checklist before marking a screen complete

- [ ] The screen looks like part of one coherent, professionally
  designed SaaS product.

- [ ] The purpose of the screen is immediately clear without reading a
  long explanation.

- [ ] Text is concise; the screen is not dominated by paragraphs or
  helper copy.

- [ ] Icons are consistent, meaningful and correctly associated with
  features.

- [ ] Primary and secondary actions are visually distinct and correctly
  placed.

- [ ] All visible controls work, or are clearly disabled/unavailable.

- [ ] Loading, empty, success, partial-success, error and permission
  states are handled truthfully where relevant.

- [ ] Data is real or clearly identified as demo/seed data; no invented
  production metrics.

- [ ] Layout is aligned, spacing and typography are consistent, and
  there is no unnecessary visual clutter.

- [ ] Desktop, tablet and mobile layouts have been checked.

- [ ] Keyboard navigation, focus visibility, labels and contrast have
  been checked.

- [ ] No tenant, store, permission, security or backend rule has been
  bypassed.

- [ ] Lint, type-check, tests and build checks pass, or failures are
  explicitly reported.

# 13. Delivery approach

12. Phase 1 — Inspect: read all project directives and inspect the
    current implementation. Produce a short visual audit before broad
    changes.

13. Phase 2 — Foundation: align tokens and shared components with the
    approved UI specification. Avoid changing architecture.

14. Phase 3 — Core screens: refine the application shell and
    highest-frequency merchant workflows first, then proceed module by
    module.

15. Phase 4 — Responsive and states: complete mobile/tablet layouts,
    loading/empty/error states, accessibility and interaction feedback.

16. Phase 5 — Verification: run checks, inspect rendered pages and
    provide evidence of what changed.

# 14. Required Claude Code completion report

- List the screens/components reviewed and improved.

- Summarise the main visual and usability issues found and how they were
  addressed.

- Identify any screens that remain text-heavy and explain why the text
  is necessary, if applicable.

- List icon-system and reusable-component changes.

- Report responsive and accessibility checks performed.

- Report lint, type-check, tests and build results.

- List incomplete items, blockers, assumptions and any approval
  required.

- Confirm explicitly that no architecture, database, tenancy, security
  or business-logic redesign was made under this directive.

# 15. Initial command to give Claude Code

Read this directive together with every existing DigiTechzo Commerce
project document, especially the product requirements, business logic,
global positioning, UI/navigation, system-status, cost-efficiency, AI
integration and AI-agent execution directives. Treat this document
strictly as an additional visual-quality and UI/UX execution standard.
Do not let it override or modify architecture, business logic, security,
tenancy, infrastructure or approved product scope.

> *First inspect the repository and the existing product screens.
> Produce a concise UI quality audit and a proposed screen-by-screen
> improvement order. Do not start a broad rewrite. Then improve the
> interface incrementally, using the existing stack and project
> conventions. The result must look and behave like a premium,
> production-grade commerce SaaS platform—not an AI-generated prototype
> or generic dashboard template. Prioritise visual feature recognition,
> consistent meaningful icons, compact layouts, clear hierarchy, concise
> microcopy, real interactions, responsive behaviour and accessibility.
> Avoid unnecessary text, repeated generic cards, decorative clutter,
> fake data and non-functional controls. Verify each change in the
> rendered UI and run the available quality checks. Report progress and
> blockers in simple, non-technical language. Do not make architecture
> or commercial decisions under this directive; ask before any change
> outside its UI/UX scope.*

Important: This document is an execution directive, not permission to
change the platform's technical foundation. The existing approved
project documents remain authoritative for architecture, functionality,
security and business rules.
