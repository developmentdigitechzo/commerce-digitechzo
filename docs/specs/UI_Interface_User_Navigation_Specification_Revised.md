**DIGITECHZO COMMERCE**

**UI INTERFACE & USER NAVIGATION\
CONTROL SPECIFICATION**

*Claude Code implementation document for a premium, intuitive and
scalable SaaS experience*

**PRODUCT: DigiTechzo Commerce\
**BRAND: Commerce, Connected.\
VERSION 1.0 \| DECEMBER 2026

# 1. Purpose and Source of Truth

This document defines the information architecture, application shell,
navigation hierarchy, interaction patterns, user controls, onboarding
flows and UI quality requirements for DigiTechzo Commerce. It is written
for Claude Code to inspect and implement against the actual source
repository.

Use this specification together with the approved DigiTechzo Commerce
Product Requirements Document and Business Logic Document, which define
the platform scope, modules, workflows and multi-tenant business rules,
and the DigiTechzo Commerce Global Brand Positioning Directive, which
defines the brand and visual direction.

Approved brand direction: "DigiTechzo Commerce", "Commerce, Connected."
and "The intelligent operating platform for modern commerce." The
interface must feel like a mature global SaaS product: calm, premium,
clear, consistent and highly usable. Do not imitate another product\'s
exact interface.

The connected repository and its current technical state must be
inspected before implementation. Claude must verify the actual
framework, routes, components, roles, permissions and workflows. Treat
the approved product requirements and business logic as the target
product definition; document any repository or architecture conflicts
before making a major change.

# 2. Core UX Principles

-   Clarity before density: merchants should understand where they are,
    what they can do next and what each action will change.

-   One unified product: native stores and connected external stores
    share the same platform shell and common automation/intelligence
    areas where capabilities permit.

-   Two equal entry journeys: Create a New Store and Connect Existing
    Store must be equally visible during signup and onboarding.

-   Context always visible: show the active organization and active
    store clearly; never make users guess which store they are editing.

-   Progressive disclosure: show essential controls first; place
    advanced configuration in clearly named secondary sections.

-   Safe actions: destructive, financial, customer-facing and
    irreversible actions require confirmation and appropriate
    permissions.

-   Honest states: show real data, real integration capabilities and
    clear setup status. Never use fake metrics or pretend an integration
    is connected.

-   Consistent interaction: buttons, forms, tables, filters, dialogs,
    notifications and empty states behave consistently across modules.

-   Responsive by design: desktop navigation must translate cleanly to
    tablet and mobile without hiding essential actions.

-   Accessible by default: keyboard support, visible focus, sufficient
    contrast, semantic labels and non-colour status indicators.

# 3. Global Application Shell

Build one reusable authenticated application shell. All merchant-facing
modules should use the same shell, page header, navigation patterns and
interaction rules.

  -----------------------------------------------------------------------
  Area                                Expected behaviour
  ----------------------------------- -----------------------------------
  Primary navigation / sidebar        Persistent desktop navigation with
                                      clear section labels and icons.
                                      Support expanded and collapsed
                                      states. On mobile, open as an
                                      accessible drawer.

  Top application bar                 Show organization/store context,
                                      optional store switcher,
                                      notifications, help/documentation
                                      and account menu.

  Breadcrumbs                         Show hierarchy for deep pages, e.g.
                                      Stores \> Store name \>
                                      Integrations \> WooCommerce. Parent
                                      items navigate back.

  Page header                         Use a clear page title, short
                                      description where useful, and one
                                      primary action. Secondary actions
                                      should not compete visually.

  Content canvas                      Use consistent max-widths, spacing,
                                      responsive grids and predictable
                                      page templates.

  Feedback layer                      Use inline validation, non-blocking
                                      toast messages, confirmation
                                      dialogs and persistent banners for
                                      important integration/account
                                      issues.

  Account menu                        Profile, preferences, team/users,
                                      subscription/billing access as
                                      permitted, and sign out.

  Contextual help                     Link to the relevant guide or
                                      support path for the current
                                      module; avoid generic dead-end help
                                      buttons.
  -----------------------------------------------------------------------

# 4. Recommended Merchant Navigation Architecture

Use the following as the target information architecture. During
implementation, map it to the audited product capabilities. Do not
display menu items as available features if they are not implemented or
enabled for that merchant\'s plan/store type.

  --------------------------------------------------------------------------------
  Navigation group        Menu item               Purpose / main controls
  ----------------------- ----------------------- --------------------------------
  Workspace               Overview                Store summary, key activity,
                                                  setup checklist, recent
                                                  orders/events, workflow health
                                                  and next recommended action.

  Workspace               Stores                  List stores, create store,
                                                  connect existing store, switch
                                                  active store, store status and
                                                  store settings.

  Commerce                Products                Product list, search/filter,
                                                  create/edit product, categories,
                                                  variants, media and
                                                  availability. Native stores only
                                                  unless external sync supports
                                                  it.

  Commerce                Orders                  Order list, order detail,
                                                  status, payment/shipping summary
                                                  and external order reference.
                                                  Connected stores may be
                                                  read/synced according to
                                                  permissions.

  Commerce                Customers               Customer profiles, purchase
                                                  history and permitted
                                                  contact/consent information.

  Commerce                Inventory               Stock levels, adjustments and
                                                  low-stock state for supported
                                                  native or synchronized stores.

  Engagement              Automations             Workflow list, templates,
                                                  status,
                                                  trigger/condition/delay/action
                                                  setup, enable/pause and
                                                  execution history.

  Engagement              Messages                Eligible channel activity,
                                                  message status, templates and
                                                  delivery records, subject to
                                                  channel/provider capabilities.

  Engagement              Audience                Segments and customer groups
                                                  only when supported by available
                                                  data and consent rules.

  Intelligence            Analytics               Sales/store activity, funnel,
                                                  customer behaviour and workflow
                                                  outcome reports with clear
                                                  date/store filters.

  Intelligence            Insights                AI-generated summaries or
                                                  explanations grounded in
                                                  merchant data; clearly
                                                  distinguish AI suggestions from
                                                  verified facts.

  Connections             Integrations            WooCommerce, Shopify and custom
                                                  website connections;
                                                  permissions, sync status, event
                                                  health, reconnect and
                                                  disconnect.

  Connections             Developer Center        API keys, SDK guides, event
                                                  schemas, test events, webhooks
                                                  and integration logs when
                                                  available.

  Administration          Team & Access           Users, invitations, roles and
                                                  permissions within the tenant.

  Administration          Billing & Usage         Plan, subscription status, usage
                                                  meters, invoices/payment method
                                                  where implemented.

  Administration          Settings                Organization, store profile,
                                                  domain, currency, locale,
                                                  notifications, consent and
                                                  security settings.
  --------------------------------------------------------------------------------

Keep the sidebar concise. If a module is not in the MVP, hide it or show
a clearly labelled "Coming later" only if the founder approves that
public roadmap disclosure. Never create dead navigation links.

# 5. Store Context and Multi-Store Controls

-   Treat the merchant organization/tenant as the workspace owner. A
    tenant may contain multiple stores.

-   Provide a store switcher in the top bar when a user has more than
    one store. Show store name, platform type (DigiTechzo, WooCommerce,
    Shopify, Custom) and connection/health indicator.

-   Show an explicit "All stores" context only on pages whose data can
    safely aggregate across stores. Otherwise require a specific store
    selection.

-   Remember the last selected store where safe and permitted, but make
    the active context visible at all times.

-   Store-specific pages must clearly identify the active store in the
    page title or context header.

-   Do not allow a store switch to silently submit or save a form
    against a different store. Warn about unsaved changes.

-   Every server request and background action must enforce tenant/store
    authorization. Frontend store filters are not a security boundary.

# 6. Onboarding and First-Run Experience

## 6.1 Entry selection

After account creation and verification, present two equally weighted
choices:

  -----------------------------------------------------------------------
  Choice                  Description             Primary action
  ----------------------- ----------------------- -----------------------
  Create a New Store      Launch and manage a new Create Store
                          storefront using        
                          DigiTechzo Commerce.    

  Connect Existing Store  Keep the current        Connect Store
                          website and connect it  
                          to DigiTechzo Commerce. 
  -----------------------------------------------------------------------

## 6.2 Create a New Store flow

1.  Welcome and organization setup: organization name and required
    account details.

2.  Store profile: store name, domain/subdomain options if supported,
    country/region, currency and time zone.

3.  Store basics: brand identity and storefront theme selection from
    available themes.

4.  Catalog setup: add first product, categories and variants; allow
    skipping if the merchant wants to configure later.

5.  Commerce configuration: shipping, tax and payment setup with clear
    prerequisites and provider status.

6.  Preview and validation: show what is complete and what blocks
    publishing.

7.  Publish: require explicit confirmation; show live status and next
    recommended actions.

8.  Activation: guide the merchant to add products, test checkout and
    optionally enable supported workflows.

Do not force every setup step into one long form. Use a stepper with
save-and-resume, clear required/optional labels, validation at the
relevant step and a progress summary. Never mark payment, tax, domain or
shipping setup complete unless verified.

## 6.3 Connect Existing Store flow

9.  Choose platform: WooCommerce, Shopify or Custom Website. Display
    only integrations actually available in the current release.

10. Enter store domain or start the official authorization/install flow.

11. Explain requested permissions in plain language before the merchant
    authorizes.

12. Connect securely and show authorization progress.

13. Run initial discovery/sync and show what data/capabilities are
    available.

14. Display integration health, last sync, last received event and any
    required setup action.

15. Send or receive a test event where supported; show clear
    success/failure detail.

16. Configure eligible workflows and communication channels, including
    consent and stop rules.

17. Activate only after the merchant reviews the workflow and confirms.

Never imply that an external integration can control every part of the
store. Explain capability differences. For connected stores, the
existing platform remains the source of truth for checkout and orders
unless an explicitly approved integration design states otherwise.

# 7. Page-Level Interaction Patterns

  -----------------------------------------------------------------------
  Pattern                             Rules
  ----------------------------------- -----------------------------------
  Lists and tables                    Include search, relevant filters,
                                      sort, pagination, clear column
                                      labels and empty/loading/error
                                      states. Keep row actions
                                      predictable.

  Detail pages                        Use a consistent title/header,
                                      status, key facts, tabs or
                                      sections, primary action and
                                      activity/history where relevant.

  Create/edit forms                   Group related fields, explain
                                      required fields, validate inline,
                                      preserve user input after
                                      recoverable errors and prevent
                                      accidental double submission.

  Primary/secondary actions           One visually dominant primary
                                      action per page area. Destructive
                                      actions must not look like normal
                                      primary actions.

  Dialogs and drawers                 Use for focused tasks, quick edits
                                      and confirmations. Avoid very long
                                      multi-step workflows inside small
                                      modals.

  Filters                             Show active filters, allow clearing
                                      them and preserve context when
                                      navigating back where practical.

  Status labels                       Use text plus icon/shape; never
                                      rely on colour alone. Provide clear
                                      states such as Connected, Syncing,
                                      Action required, Degraded and
                                      Disconnected.

  Toasts                              Use for brief success or failure
                                      confirmation. Important unresolved
                                      issues must remain visible on the
                                      page.

  Empty states                        Explain why the page is empty and
                                      offer one relevant next action,
                                      e.g. Add product, Connect store or
                                      Create workflow.

  Loading states                      Use skeletons or progress
                                      indicators that preserve layout;
                                      avoid blank screens and indefinite
                                      spinners.

  Error states                        Explain what failed, whether data
                                      was saved and the next safe action.
                                      Provide retry only when retry is
                                      valid.

  Unsaved changes                     Warn before leaving or switching
                                      store when edits would be lost.
  -----------------------------------------------------------------------

# 8. Automation Builder UI

The automation builder should express the platform\'s defined workflow
logic in a visual, understandable sequence:

Trigger → Conditions → Delay → Action → Stop conditions → Outcome

-   Present each workflow as a readable sequence of steps, not a dense
    technical configuration screen.

-   Provide templates for supported workflows such as eligible abandoned
    checkout follow-up, order confirmation, payment reminder,
    post-purchase feedback and repeat-purchase reminders.

-   Show the trigger source, required event data, conditions, delay,
    channel/action, stop rules and expected outcome.

-   Clearly label unavailable data or unsupported actions for a
    connected platform.

-   Before activation, show a review screen with audience eligibility,
    channel consent, frequency limits, stop-on-purchase behaviour and
    estimated configuration scope. Do not invent predicted revenue.

-   Provide Draft, Active, Paused and Needs attention states where
    applicable.

-   Execution history should show timestamp, trigger, decision, action
    result, retry/error and safe redacted context.

-   Allow pause/disable controls with clear confirmation and explain
    what happens to queued executions.

-   Require human approval for sensitive actions such as refunds, order
    edits, financial commitments and other consequential actions.

# 9. Integration Management UI

-   Each integration card/detail page should show platform, connected
    store, connection state, permissions/capabilities, last successful
    sync and last event received.

-   Provide clear actions: Connect, Reconnect, Test connection, View
    logs and Disconnect, according to the actual integration state.

-   Explain permission scopes and data access before authorization.

-   Show actionable errors such as expired authorization, missing
    webhook, failed sync or unsupported capability.

-   Disconnect must require confirmation and explain the impact on
    future sync/workflows and data retention. Never delete merchant data
    silently.

-   Credentials must never be displayed in plaintext. Provide
    rotate/revoke controls where supported.

-   Show connection status using text and icon, not colour alone.

# 10. Role-Based Navigation and Permissions

  -----------------------------------------------------------------------
  Role example                        Navigation/control expectations
  ----------------------------------- -----------------------------------
  Owner                               Full tenant access,
                                      subscription/billing, team
                                      administration, store management
                                      and sensitive approvals.

  Admin                               Manage assigned stores and
                                      operational settings; billing or
                                      ownership actions may be
                                      restricted.

  Manager                             Manage permitted commerce and
                                      workflow operations without
                                      organization ownership controls.

  Staff                               Access only assigned modules and
                                      actions; hide or disable
                                      unauthorized actions with a clear
                                      explanation.

  Platform Super Admin                Separate internal administrative
                                      interface for tenant lifecycle,
                                      plans, platform health and audit.
                                      Must not be mixed into merchant
                                      navigation.
  -----------------------------------------------------------------------

These are recommended role patterns. Claude must inspect the existing
auth/role implementation and implement least-privilege permissions
consistent with the approved product model. Enforce permissions on the
server for every protected action, not only by hiding buttons.

# 11. Platform Super-Admin Interface

-   Use a separate route/layout and access boundary for platform
    administrators.

-   Provide tenant/store directory, subscription/plan controls,
    integration/queue health, platform-level audit logs and support
    tools.

-   Support staff must only see merchant data required for an authorized
    support task.

-   Show audit trails for sensitive admin actions.

-   Do not provide unrestricted impersonation. If support impersonation
    is ever implemented, require explicit authorization, time limits,
    visible banner and audit logging.

-   Never expose one tenant\'s customer or order data while supporting
    another tenant.

# 12. Navigation Behaviour and Responsive Controls

  -----------------------------------------------------------------------
  Viewport                            Navigation behaviour
  ----------------------------------- -----------------------------------
  Desktop                             Expanded sidebar by default where
                                      space permits; collapsible to icon
                                      rail. Main content resizes
                                      smoothly. Tooltips appear for
                                      icon-only items.

  Tablet                              Use compact/collapsible sidebar or
                                      drawer depending on available
                                      width. Keep page actions
                                      accessible.

  Mobile                              Use a drawer opened by an
                                      accessible menu button, with clear
                                      close control and focus management.
                                      Keep the active store and key
                                      account controls reachable.

  Small screens                       Tables may scroll horizontally or
                                      transform into readable stacked
                                      rows. Forms become single-column.
                                      Dialogs adapt to full-screen sheets
                                      where necessary.
  -----------------------------------------------------------------------

-   Use consistent active, hover, focus, pressed and disabled states.

-   Keyboard users must be able to open/close navigation, traverse
    links, activate controls and return focus to the triggering element.

-   Do not hide critical actions only in hover menus.

-   Prevent accidental navigation while a form is submitting; provide
    clear progress and duplicate-submit protection.

-   Preserve browser back/forward behaviour and meaningful URLs for
    primary pages.

# 13. Search, Notifications and Help

-   If global search is implemented, search only data the current user
    is authorized to access and clearly distinguish products, orders,
    customers and settings.

-   Notifications should be actionable and scoped to the current
    tenant/store. Include unread/read state and link to the relevant
    issue.

-   Use notification preferences for non-critical updates. Critical
    security or integration failures must remain visible until
    addressed.

-   Contextual help should open the relevant setup guide or
    documentation page. Do not ship placeholder links.

-   Do not add a command palette or advanced global search unless it has
    real functionality and can be maintained.

# 14. Accessibility, Visual Quality and Micro-Interactions

-   Meet WCAG-aligned basics: semantic structure, keyboard access,
    visible focus, sufficient contrast, labels, error associations and
    accessible dialogs.

-   Support reduced-motion preferences. Motion should communicate state
    or spatial relationship, not decorate every interaction.

-   Use consistent iconography and text labels. Avoid icon-only controls
    unless the meaning is universally clear and a tooltip/accessible
    name is provided.

-   Ensure charts have text summaries or accessible data alternatives.

-   Use consistent spacing, typography, component sizes and responsive
    breakpoints from the shared design system.

-   Prevent layout shifts when loading data or displaying validation
    messages.

-   Test long merchant names, long product titles, empty values, large
    tables and localization/currency formats.

# 15. Technical and Data Safety Requirements

-   Tenant and store context must be resolved and authorized server-side
    for every page data request and mutation.

-   Do not treat frontend navigation visibility as authorization.

-   Protect destructive operations with permission checks, confirmation
    and audit logging where appropriate.

-   Do not expose API secrets, payment credentials or private customer
    data in URLs, browser logs or UI source.

-   Connected-store UI must reflect actual API scopes, sync results and
    platform capabilities.

-   Automation UI must reflect real workflow execution status and stop
    conditions; never imply a message was sent when it was only queued
    or failed.

-   Analytics must be tenant/store scoped and explain date ranges,
    attribution and definitions.

-   Do not display fake demo metrics, fabricated notifications, invented
    customers or false connection states in production.

# 16. Claude Code Execution Plan

  -----------------------------------------------------------------------
  Phase                   Tasks                   Exit criteria
  ----------------------- ----------------------- -----------------------
  1\. Audit               Inspect repository,     UI inventory,
                          routes, current         navigation map, known
                          screens, roles,         gaps and regression
                          component library, data baseline.
                          model and working user  
                          journeys. Capture       
                          baseline screenshots    
                          and tests where         
                          possible.               

  2\. IA and flows        Map every existing      Approved page tree,
                          capability to           route map and user-flow
                          navigation. Mark MVP,   diagrams.
                          later and unavailable   
                          features. Define        
                          journeys and permission 
                          matrix.                 

  3\. Design system       Define tokens,          Reusable components and
                          typography, spacing,    design-system
                          navigation, buttons,    documentation.
                          forms, tables, dialogs, 
                          feedback and responsive 
                          rules.                  

  4\. App shell           Implement responsive    Consistent shell with
                          sidebar, top bar, store working navigation and
                          switcher, breadcrumbs,  active context.
                          account menu and        
                          notification/help       
                          patterns.               

  5\. Onboarding          Implement both equal    Both journeys work
                          entry paths and         end-to-end in test
                          step-by-step setup with environment.
                          progress, validation    
                          and resume.             

  6\. Core module UI      Implement commerce,     No dead links; each
                          automation, analytics,  visible control has a
                          integrations and        real action.
                          administration screens  
                          according to actual MVP 
                          scope.                  

  7\. Permissions         Implement role-based    Unauthorized UI and API
                          navigation and          actions are blocked.
                          server-side             
                          authorization; test     
                          tenant/store            
                          boundaries.             

  8\. QA and refinement   Run responsive,         Critical user journeys
                          accessibility, browser, pass; defects
                          interaction, regression documented and
                          and tenant isolation    resolved.
                          tests.                  
  -----------------------------------------------------------------------

# 17. Required Testing Checklist

-   Test all sidebar links, breadcrumbs, store switcher, account menu,
    notification links and browser navigation.

-   Test both onboarding journeys from signup through successful setup
    and first useful action.

-   Test unsaved changes, validation failures, network errors, retries
    and duplicate submissions.

-   Test desktop, tablet and mobile layouts, including narrow screens
    and long content.

-   Test each role\'s permitted and prohibited navigation/actions on
    both UI and API.

-   Test tenant A cannot access tenant B\'s pages, records, search
    results, exports, notifications or background job outcomes.

-   Test integration states: not connected, authorizing, syncing,
    connected, action required, degraded and disconnected.

-   Test automation draft/active/paused states, stop-on-purchase,
    opt-out, frequency caps and execution logs.

-   Test accessibility basics with keyboard-only navigation and
    screen-reader-friendly labels.

-   Verify no dead buttons, fake data, broken links, console errors,
    layout overflow or unintended production calls.

# 18. Acceptance Criteria

-   A new merchant can understand the product and choose either
    onboarding path without confusion.

-   A merchant with multiple stores can always identify and switch the
    active store safely.

-   Navigation is predictable, concise and consistent across all
    merchant modules.

-   Every visible control has a working, permission-checked action or is
    clearly marked unavailable.

-   Users can understand loading, empty, success, warning and failure
    states without technical assistance.

-   The UI is responsive, accessible and consistent with the approved
    global brand direction.

-   Sensitive actions are protected by role permissions and appropriate
    confirmations.

-   All data and actions remain correctly isolated by tenant and store.

-   Automations and integrations show truthful status and actionable
    diagnostics.

-   Automated and manual test evidence is recorded before release.

# 19. Founder Approval Boundaries

Claude may make reversible UI implementation decisions that follow the
audited architecture and this specification. Ask the founder before
changing product naming/positioning, pricing, permission policy,
customer-facing promises, major navigation concepts that materially
alter product scope, paid services, production deployment or any action
that can affect live customer data.

When a decision is needed, explain it in plain language, give one
recommended option and state the business impact. Do not repeatedly ask
the non-technical founder to make routine design or engineering
decisions.

# 20. Master Prompt --- Paste into Claude Code

> You are the lead product UX, UI architecture and frontend
> implementation agent for DigiTechzo Commerce. Follow the attached UI
> Interface & User Navigation Control Specification, the approved
> DigiTechzo Commerce Product Requirements Document and Business Logic
> Document and the Global Brand Positioning Directive.\
> \
> First inspect the actual repository, routes, existing screens,
> framework, component system, roles, permissions and current working
> flows. Do not assume the stack or create dead-end placeholder pages.
> Build an inventory of current screens and map real capabilities to the
> target navigation. Mark features as MVP, later or unavailable; do not
> expose unimplemented features as working.\
> \
> Implement a consistent global SaaS application shell with responsive
> sidebar navigation, top bar, tenant/store switcher, breadcrumbs,
> account controls, notifications and contextual help. Use the approved
> brand direction "Commerce, Connected." and maintain a premium,
> minimal, globally credible visual experience.\
> \
> Preserve the two equal merchant journeys: Create a New Store and
> Connect Existing Store. Implement clear step-by-step onboarding with
> progress, validation, save/resume and honest integration capability
> status. Connected stores must remain under their existing commerce
> platform\'s source-of-truth model as defined by the product plan.\
> \
> Use reusable components and design tokens. Every visible button, link,
> menu, filter, form and control must perform a real action, be
> correctly permission-checked, or be clearly marked unavailable. No
> dead buttons, fake metrics, fake connection states or fabricated
> notifications.\
> \
> Enforce tenant/store permissions on the server, not just by hiding
> navigation items. Keep merchant navigation separate from platform
> super-admin. Protect destructive actions, unsaved changes, customer
> data and integration credentials.\
> \
> Work in phases: audit → information architecture and user flows →
> design system → app shell → onboarding → core module screens →
> permissions → QA. Test desktop, tablet and mobile, keyboard
> accessibility, empty/loading/error/success states, browser
> back/forward, integration states, role permissions and cross-tenant
> isolation. Run relevant tests and fix regressions before claiming
> completion.\
> \
> The founder is non-technical. Make routine reversible decisions
> independently, document them and provide plain-language progress
> reports. Ask only for material business, legal, pricing,
> customer-impact or irreversible approvals. Start with the audit and
> navigation map; do not begin a broad redesign before understanding the
> current codebase.

# 21. Final Product Principle

The interface should make a complex commerce platform feel simple to
operate. Users should always know which workspace and store they are in,
where they can go, what an action will do, whether it succeeded and how
to recover if it fails. Premium design is valuable only when navigation,
permissions, data context and real workflows are dependable.
