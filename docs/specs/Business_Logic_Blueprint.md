**DigiTechzo**

**COMMERCE**

**Business Logic, Product Blueprint\
& Integration Architecture**

A unified e-commerce platform to build new online stores,\
connect existing stores, automate operations and understand business
performance.

**PRODUCT PLANNING DOCUMENT \| VERSION 1.0 \| DECEMBER 2026**

# Document Purpose & Status

This document defines the proposed business logic and product direction
for DigiTechzo Commerce. It consolidates the product decisions and
integration concepts discussed so far into a working blueprint for
product design, engineering estimation, MVP planning and customer
validation.

Status: Planning blueprint. It is not a final technical specification,
legal compliance assessment, or guarantee that every proposed
integration capability is available on every third-party platform. API
permissions, platform policies, messaging rules and technical
feasibility must be validated before implementation.

# Executive Summary

DigiTechzo Commerce is envisioned as one unified, multi-tenant
e-commerce SaaS platform with two primary entry paths:

-   Create a New Store: a merchant creates and manages a new online
    storefront using DigiTechzo Commerce.

-   Connect an Existing Store: a merchant keeps an existing Shopify,
    WooCommerce or custom-built e-commerce website and connects it to
    DigiTechzo Commerce for automation, customer engagement and business
    intelligence.

Both paths should use shared SaaS foundations wherever practical:
merchant accounts, store records, integration management, event
ingestion, automation workflows, AI assistance, analytics, billing,
security and support.

The central product principle is: merchants should not need to migrate
an existing website to benefit from DigiTechzo Commerce. For connected
stores, DigiTechzo acts as an intelligence and automation layer
alongside the merchant\'s existing commerce platform.

# 1. Product Vision & Positioning

## 1.1 Vision

Help e-commerce businesses build, automate, understand and grow their
online operations through one connected platform.

## 1.2 Positioning statement

DigiTechzo Commerce is an e-commerce operating platform that enables
businesses to launch a new online store or connect an existing store to
automation, customer retention and business intelligence capabilities.

## 1.3 Core promise

-   Build: create a new online store and manage core commerce
    operations.

-   Connect: integrate an existing e-commerce website without replacing
    it.

-   Automate: reduce repetitive tasks using configurable rules and AI
    assistance.

-   Understand: view useful operational and customer insights from
    connected commerce data.

-   Grow: improve customer follow-up, repeat purchase activity and store
    operations.

## 1.4 What the product is not

-   It is not only a website builder.

-   It is not an AI chatbot alone.

-   It should not require existing merchants to migrate their website.

-   It should not promise that every anonymous visitor or cart can be
    recovered.

-   It should not claim guaranteed revenue increases or recovery
    percentages.

# 2. Target Customers & Use Cases

  -----------------------------------------------------------------------
  **Segment**       **Current         **Primary need**  **DigiTechzo
                    situation**                         value**
  ----------------- ----------------- ----------------- -----------------
  New e-commerce    Needs a first     Launch and manage Store builder +
  business          online store      a store           operations +
                                                        automation

  Existing          Has a live        Automate carts,   Plugin + shared
  WooCommerce       WordPress store   orders and        automation
  merchant                            follow-ups        platform

  Existing Shopify  Has a live        Connect store     Shopify
  merchant          Shopify store     data and automate app/OAuth +
                                      workflows         APIs/webhooks

  Custom-built      Uses React,       Connect commerce  JavaScript SDK +
  e-commerce        Next.js, Laravel, events and        server-side REST
  merchant          PHP, Node.js or   automate          API
                    another stack     operations        

  Non-commerce      Has forms or      Lead follow-up    Possible later
  business website  enquiries but no  and enquiry       extension; not
                    cart/checkout     automation        full cart
                                                        recovery without
                                                        cart events
  -----------------------------------------------------------------------

Initial ideal customer profile: small and growing online retailers that
already receive website traffic and orders, but manage customer
follow-ups, cart recovery, order communication or reporting manually.
Validate the strongest segment through interviews and pilot usage before
committing to broad feature development.

# 3. Product Structure: Two Onboarding Paths

## 3.1 Path A -- Create a New Store

1.  Visitor selects Create Your Store.

2.  Merchant creates an account and verifies contact details.

3.  Merchant enters store name, business category, currency, country and
    basic business information.

4.  Platform provisions a tenant-scoped store and starter storefront.

5.  Merchant configures domain, theme, products, variants, inventory,
    shipping, taxes and payment methods.

6.  Merchant previews and publishes the storefront after required setup
    checks.

7.  Merchant can enable eligible automation and analytics modules.

## 3.2 Path B -- Connect an Existing Store

8.  Visitor selects Connect Existing Store.

9.  Merchant selects WooCommerce, Shopify or Custom Website.

10. Merchant provides the store URL and completes the relevant
    authorization or installation flow.

11. DigiTechzo verifies the integration, stores credentials securely and
    creates a store connection record.

12. Initial sync imports only the data required and authorized for
    enabled features.

13. Integration diagnostics verify event delivery, order sync and
    customer identity mapping.

14. Merchant selects and configures automation workflows.

15. Merchant tests workflows, confirms consent and messaging settings,
    then activates them.

The connected website remains the merchant\'s system of record for
storefront, checkout and orders unless a specific integration contract
states otherwise. DigiTechzo should avoid silently taking over checkout,
payment processing or order ownership.

# 4. Core Product Modules

  -----------------------------------------------------------------------
  **Module**              **Responsibilities**    **MVP priority**
  ----------------------- ----------------------- -----------------------
  Merchant & Tenant       Accounts,               P0
  Management              organizations, roles,   
                          tenant isolation, store 
                          ownership               

  Store Builder           Storefront, catalog,    P1 for unified product;
                          product variants, cart, separate workstream
                          checkout, themes        

  Store Management        Products, orders,       P0 for connected stores
                          customers, inventory    
                          views and sync          

  Integration Hub         Connect, configure,     P0
                          monitor and disconnect  
                          platforms               

  Event Ingestion         Receive, validate,      P0
                          normalize and           
                          deduplicate commerce    
                          events                  

  Automation Engine       Trigger, condition,     P0
                          delay, action, retries, 
                          stop conditions         

  Customer Engagement     WhatsApp/email channel  P0/P1
                          configuration and       
                          delivery status         

  AI Assistance           Classification,         P1
                          drafting, summarization 
                          and grounded support    
                          responses               

  Business Intelligence   Cart funnel, order      P1
                          trends, recovery        
                          reporting and workflow  
                          metrics                 

  SaaS Billing & Usage    Plans, limits, usage    P1
                          metering, invoices and  
                          subscription status     

  Developer Center        SDK docs, API keys,     P1 for custom
                          test console, logs and  integration
                          diagnostics             
  -----------------------------------------------------------------------

# 5. Integration Hub -- Business Logic

## 5.1 Integration options

  -----------------------------------------------------------------------
  **Integration**         **Merchant experience** **Technical mechanism**
  ----------------------- ----------------------- -----------------------
  WooCommerce             Install DigiTechzo      WordPress plugin,
                          plugin, authorize       WooCommerce REST API,
                          connection, verify      webhooks and
                          store                   plugin-side
                                                  cart/checkout tracking

  Shopify                 Select Connect Shopify, Shopify app/OAuth,
                          authorize app           Admin APIs and
                          permissions, complete   webhooks, subject to
                          setup                   current platform
                                                  requirements

  Custom Website          Enter domain, create    JavaScript SDK for
                          credentials, install    browser events +
                          SDK and configure       authenticated REST API
                          server API              for trusted server
                                                  events
  -----------------------------------------------------------------------

## 5.2 Common connection lifecycle

16. Connection initiated: merchant chooses platform and enters the
    required store details.

17. Authorization: platform-specific OAuth, plugin authorization or API
    credential exchange is completed.

18. Tenant binding: the connection is attached to the correct DigiTechzo
    tenant and store.

19. Credential storage: secrets are encrypted and never exposed to
    browser code.

20. Capability discovery: identify which data and events the integration
    can provide.

21. Initial synchronization: fetch only the data required for enabled
    features, with pagination and rate-limit handling.

22. Event setup: register webhooks and/or install SDK tracking.

23. Verification: send test events and verify signatures, store mapping
    and event processing.

24. Activation: merchant enables workflows after testing and consent
    configuration.

25. Monitoring: show connection health, last successful sync, failed
    events and reauthorization needs.

26. Disconnection: revoke tokens where supported, disable event
    processing and apply the merchant\'s data-retention/deletion
    choices.

## 5.3 Connection states

  -----------------------------------------------------------------------
  **State**               **Meaning**             **Expected action**
  ----------------------- ----------------------- -----------------------
  Not connected           No integration          Start connection
                          configured              

  Pending authorization   Merchant has not        Resume setup
                          completed approval      

  Syncing                 Initial data sync is    Show progress
                          running                 

  Connected               Required connection     Allow configuration
                          checks passed           

  Action required         Permission expired,     Guide merchant to fix
                          credentials invalid or  
                          setup incomplete        

  Degraded                Some events or sync     Show diagnostics and
                          jobs are failing        retry

  Disconnected            Merchant or platform    Stop workflows and
                          revoked connection      offer reconnect
  -----------------------------------------------------------------------

# 6. Custom Website SDK & REST API Logic

## 6.1 Design principle

Provide one common integration contract for custom websites regardless
of their underlying technology. React, Next.js, Laravel, PHP, Node.js
and other stacks should send normalized events to the same DigiTechzo
event ingestion and automation services.

## 6.2 Two integration layers

-   JavaScript SDK: captures browser-side events such as product viewed,
    add to cart, remove from cart and checkout started. It uses a public
    site identifier and must not contain secret credentials.

-   Server-side REST API: receives trusted events such as order created,
    payment completed, order cancelled and refund created. Requests use
    a server-side secret or signed authentication mechanism.

The JavaScript SDK must not be treated as the authoritative source for
completed orders or payment status. Server-side events should be the
source of truth for these events.

## 6.3 Proposed merchant setup

27. Merchant enters website URL and chooses the closest
    technology/framework.

28. DigiTechzo creates a store connection and a public site ID.

29. Merchant or developer installs the SDK using the documented snippet
    or supported package.

30. Merchant creates a server-side API credential from the Developer
    Center.

31. Developer maps product, cart, customer, checkout and order events to
    the DigiTechzo event contract.

32. Merchant sends test events from the website and server.

33. DigiTechzo validates event schema, tenant mapping, timestamps and
    deduplication.

34. Merchant reviews integration health and activates selected
    workflows.

## 6.4 Proposed normalized event catalogue

  -------------------------------------------------------------------------
  **Event name**          **Typical source**        **Business use**
  ----------------------- ------------------------- -----------------------
  product_viewed          Browser SDK               Product interest and
                                                    funnel analytics

  add_to_cart             Browser SDK or server     Cart creation/update

  remove_from_cart        Browser SDK or server     Cart state update

  checkout_started        Browser SDK or server     Checkout funnel and
                                                    abandonment candidate

  customer_identified     Authenticated/consented   Associate activity with
                          flow                      a known customer

  order_created           Merchant server/platform  Order confirmation and
                          webhook                   operations

  payment_completed       Merchant server/payment   Payment confirmation
                          platform event            and workflow trigger

  order_completed         Merchant server/platform  Conversion and stop
                          webhook                   recovery workflows

  order_cancelled         Merchant server/platform  Cancellation workflow
                          webhook                   

  refund_created          Merchant server/platform  Refund support and
                          webhook                   reporting
  -------------------------------------------------------------------------

## 6.5 Common event envelope

Every event should include a stable event ID, event name, store ID,
occurred-at timestamp, source, schema version and event-specific
properties. Customer identifiers should be minimized and protected.
Where applicable, include consent and communication eligibility
metadata.

## 6.6 Illustrative API example

POST /v1/events\\nAuthorization: Bearer
\<SERVER_SECRET\>\\nContent-Type: application/json\\n\\n{\\n
\"event_id\": \"evt_unique_001\",\\n \"event\": \"order_completed\",\\n
\"store_id\": \"store_123\",\\n \"occurred_at\":
\"2026-12-13T10:00:00Z\",\\n \"order\": {\\n \"order_id\":
\"ORD-1001\",\\n \"total\": 1799,\\n \"currency\": \"INR\"\\n }\\n}

## 6.7 SDK and API safeguards

-   Use public site ID only in browser code; keep secret API keys on the
    merchant server.

-   Use HTTPS for all integration traffic.

-   Authenticate server requests and rotate/revoke credentials.

-   Validate domain/store binding and event schema.

-   Deduplicate events using event_id and idempotency controls.

-   Apply rate limits, payload-size limits and abuse detection.

-   Verify signatures for platform webhooks.

-   Use retries with backoff and a dead-letter queue for persistent
    failures.

-   Avoid logging raw secrets, full payment details or unnecessary
    personal data.

-   Document supported SDK versions, API versions and deprecation
    policy.

# 7. Event Processing & Automation Engine

## 7.1 Core workflow model

An automation is a configurable sequence: Trigger → Conditions → Delay →
Actions → Stop conditions → Outcome tracking.

  -----------------------------------------------------------------------
  **Component**           **Business logic**      **Example**
  ----------------------- ----------------------- -----------------------
  Trigger                 Event or scheduled      checkout_started
                          condition starts        
                          workflow                

  Condition               Check eligibility and   Customer contact exists
                          context                 and consent permits
                                                  channel

  Delay                   Wait for configured     Wait 60 minutes
                          interval                

  Action                  Execute a permitted     Send approved WhatsApp
                          operation               template

  Stop condition          Prevent irrelevant or   Order completed or
                          duplicate action        opt-out received

  Retry policy            Handle temporary        Retry transient
                          failures safely         provider errors with
                                                  limits

  Outcome                 Record result for       Message delivered,
                          analytics               clicked, order
                                                  attributed
  -----------------------------------------------------------------------

## 7.2 Example workflows

  ---------------------------------------------------------------------------------
  **Workflow**      **Trigger**            **Action**             **Stop/guard
                                                                  condition**
  ----------------- ---------------------- ---------------------- -----------------
  Abandoned cart    Checkout started and   Send eligible          Stop on purchase,
                    no completed order     follow-up via selected opt-out,
                    after configured       channel                ineligible
                    window                                        consent or
                                                                  expired cart

  New order         Order created          Send order             Avoid duplicate
  confirmation                             confirmation           event processing

  Payment           Payment completed      Send payment           Verify trusted
  confirmation                             receipt/confirmation   payment event

  Pending payment   Order remains unpaid   Send reminder          Stop when payment
  reminder          after configured delay                        completes or
                                                                  order cancels

  Post-purchase     Order                  Request feedback       Respect channel
  feedback          fulfilled/delivered,                          consent and
                    where status is                               frequency limits
                    available                                     

  Repeat purchase   Customer meets         Send relevant reminder Exclude opted-out
  reminder          product/category                              or suppressed
                    timing rule                                   customers

  Restock           Inventory becomes      Notify subscribed      Verify stock and
  notification      available              interested customers   subscription
                                                                  status
  ---------------------------------------------------------------------------------

## 7.3 Abandoned cart definition

An abandoned cart should be treated as a candidate, not an immediate
fact. The platform needs a cart or checkout identifier, a configured
inactivity window, a known customer contact where available,
consent/eligibility checks, and a reliable way to determine whether an
order has since been completed.

-   Browser tracking can capture product and cart interactions but may
    be blocked, delayed or incomplete.

-   A merchant backend or platform integration should send authoritative
    order and payment events.

-   If a visitor remains anonymous, DigiTechzo cannot send a
    personalized WhatsApp or email follow-up without a valid contact and
    appropriate permission.

-   If the merchant cannot provide a reliable checkout URL, recovery
    should direct the customer to an approved and safe destination;
    never invent a checkout link.

-   Use a unique recovery workflow key per store/cart/customer and
    enforce frequency caps.

## 7.4 AI role vs deterministic automation

Use deterministic rules for predictable tasks and AI only where language
understanding or contextual generation adds value.

  -----------------------------------------------------------------------
  **Deterministic automation**        **AI-assisted capabilities**
  ----------------------------------- -----------------------------------
  Trigger order confirmation          Classify customer enquiries

  Check payment status                Summarize customer feedback

  Wait and send an approved template  Draft personalized message variants
                                      for approval

  Stop workflow after purchase        Answer grounded product/policy
                                      questions

  Assign lead using fixed rules       Categorize intent and suggest
                                      routing

  Apply frequency caps                Summarize business trends with
                                      explanations
  -----------------------------------------------------------------------

AI outputs should be grounded in merchant-approved product, policy and
order data. Sensitive actions such as refunds, order changes, discounts
or commitments should require explicit rules or human approval.

# 8. Customer Identity, Consent & Communication

## 8.1 Customer identity

DigiTechzo should support platform customer IDs, merchant customer IDs,
email and phone identifiers, but must avoid unsafe identity merging. A
customer record should be scoped to a merchant tenant and have clear
provenance for each identifier.

## 8.2 Consent and channel eligibility

-   Store channel-specific consent status, source, timestamp and purpose
    where required.

-   Provide opt-out and suppression handling.

-   Respect WhatsApp Business Platform rules, approved templates and
    applicable messaging windows.

-   Do not assume that providing a phone number automatically means
    marketing consent.

-   Apply country-specific privacy, consumer protection and electronic
    marketing requirements after legal review.

## 8.3 Message provider abstraction

Create a channel adapter layer so that WhatsApp, email and future SMS
providers can be integrated without embedding one provider\'s logic
throughout the automation engine. Track queued, sent, delivered, read
where available, failed, replied and opted-out states.

# 9. Business Intelligence & Analytics

The analytics layer should help merchants understand what is happening
in their store and which automations are working. It must distinguish
observed facts from estimates and attribution assumptions.

  -----------------------------------------------------------------------
  **Metric**                          **Definition / caveat**
  ----------------------------------- -----------------------------------
  Orders received                     Orders received from connected
                                      platform or native store

  Checkout starts                     Valid checkout_started events

  Abandonment candidates              Eligible checkout sessions without
                                      a completed order after configured
                                      window

  Messages sent                       Messages accepted by channel
                                      provider

  Delivery rate                       Delivered messages divided by
                                      messages sent where provider status
                                      exists

  Recovered orders                    Orders matched to an eligible
                                      recovery workflow using defined
                                      attribution rules

  Attributed recovery revenue         Revenue from matched orders; report
                                      attribution window and method

  Automation conversion               Conversions associated with a
                                      workflow, not proof of incremental
                                      lift

  Repeat purchase rate                Customers with more than one
                                      completed order in a defined period
  -----------------------------------------------------------------------

Avoid presenting recovery revenue as guaranteed incremental revenue.
Later experiments such as holdout groups can estimate incremental impact
more reliably.

# 10. SaaS Multi-Tenant Architecture & Data Model

## 10.1 Tenant model

Each merchant organization is a tenant. A tenant may own one or more
stores, and each store may have one native DigiTechzo storefront or an
external platform connection. Every business record, event, workflow,
credential reference and analytics query must be scoped to the correct
tenant and store.

## 10.2 Suggested core entities

  -----------------------------------------------------------------------
  **Entity**                          **Purpose / key relationships**
  ----------------------------------- -----------------------------------
  Tenant                              Merchant organization, plan, status
                                      and ownership

  User                                Login identity and tenant
                                      membership

  Role/Permission                     Role-based access control

  Store                               Store profile, currency, domain and
                                      tenant owner

  IntegrationConnection               Platform type, external store ID,
                                      status and encrypted credential
                                      reference

  Customer                            Tenant-scoped customer profile and
                                      identifiers

  Product                             External/native product identity
                                      and normalized fields

  Cart                                Cart/session identity, state and
                                      associated customer where known

  Order                               External/native order identity,
                                      status, amount and currency

  Event                               Normalized event envelope and
                                      processing status

  Workflow                            Automation definition and
                                      configuration

  WorkflowExecution                   Per-event execution state, retries
                                      and outcomes

  Message                             Channel, template, delivery state
                                      and provider reference

  ConsentRecord                       Purpose, channel, status, source
                                      and timestamp

  UsageRecord                         Metered events, messages, AI usage
                                      or other billable units

  Subscription                        Plan, billing state, limits and
                                      renewal metadata

  AuditLog                            Security-sensitive and
                                      administrative actions
  -----------------------------------------------------------------------

## 10.3 Data isolation rules

-   Enforce tenant_id and store_id checks in every service and query.

-   Never rely only on frontend filtering for tenant security.

-   Use scoped authorization and database constraints/policies where
    supported.

-   Encrypt integration secrets and sensitive data at rest and in
    transit.

-   Maintain audit trails for credential creation, access, export and
    deletion.

-   Define retention, export and deletion processes.

# 11. Security, Reliability & Operational Controls

  -----------------------------------------------------------------------
  **Area**                            **Required controls**
  ----------------------------------- -----------------------------------
  Authentication                      Secure account authentication,
                                      session controls and optional MFA

  Authorization                       Role-based access and
                                      tenant/store-level permissions

  Secrets                             Encrypted credential storage,
                                      restricted access and rotation

  Webhooks                            Signature verification, timestamp
                                      checks and replay protection

  Event pipeline                      Schema validation, deduplication,
                                      retries and dead-letter handling

  API protection                      Rate limits, quotas, abuse
                                      detection and request validation

  Privacy                             Data minimization, consent records,
                                      export/deletion and retention
                                      policy

  AI safety                           Approved knowledge sources, output
                                      controls and human escalation

  Availability                        Monitoring, backups, recovery tests
                                      and incident response

  Auditability                        Logs for integration, automation,
                                      admin and billing changes
  -----------------------------------------------------------------------

Do not store card numbers or sensitive payment authentication data in
DigiTechzo unless a separately reviewed and compliant payment
architecture requires it. Prefer payment-provider tokens/status events
and minimum necessary transaction metadata.

# 12. Subscription & Packaging Logic

Pricing should be validated with pilot customers. The following is a
packaging hypothesis, not a finalized price list.

  -----------------------------------------------------------------------
  **Plan concept**        **Potential target**    **Possible limits /
                                                  inclusions**
  ----------------------- ----------------------- -----------------------
  Starter                 Small merchants         One store, basic
                                                  integrations, limited
                                                  events/workflows, email
                                                  automation

  Growth                  Growing merchants       More events, cart
                                                  recovery, WhatsApp
                                                  channel connection,
                                                  analytics and more
                                                  workflows

  Business                Higher-volume merchants Multiple workflows,
                                                  advanced reporting, AI
                                                  assistance and higher
                                                  usage limits

  Enterprise              Larger or complex       Custom limits, support,
                          merchants               security review and
                                                  negotiated integrations
  -----------------------------------------------------------------------

-   Meter usage transparently: events, messages, AI usage, stores,
    contacts or other costly resources.

-   Show plan limits before activation and warn before overages.

-   Keep third-party WhatsApp, SMS, email and AI provider costs visible
    and define whether included or billed separately.

-   Avoid unlimited usage promises until infrastructure and provider
    costs are understood.

# 13. Marketing Website & Conversion Logic

## 13.1 Homepage positioning

Headline direction: "Build, Automate & Grow Your Online Business."

Supporting message: "Create a new online store or connect your existing
e-commerce website to powerful automation, customer follow-ups and
business intelligence."

## 13.2 Two primary calls to action

-   Create Your Store -- routes new merchants into native store
    onboarding.

-   Connect Existing Store -- routes existing merchants to Integration
    Hub and platform selection.

## 13.3 Initial marketing page map

-   Home, Features, Pricing, About, Contact / Book a Demo.

-   Store Builder, Store Management, Inventory & Orders.

-   E-commerce Automation, Abandoned Cart Recovery, WhatsApp Automation,
    AI Customer Support, Business Intelligence.

-   WooCommerce Integration, Shopify Integration, Custom Website
    Integration.

Each landing page should have one clear audience, one primary problem,
evidence-backed benefits, a relevant product explanation and a matching
CTA. Do not publish invented customer counts, recovery rates, sales
volumes or testimonials.

# 14. MVP Scope & Prioritization

## 14.1 Recommended first release

-   Tenant and merchant account foundation.

-   Integration Hub with connection status and diagnostics.

-   WooCommerce plugin as the first production connector.

-   Custom Website SDK + REST API foundation, initially tested with
    controlled demo applications.

-   Normalized event ingestion and event logs.

-   Basic automation builder/configuration for abandoned cart and order
    notifications.

-   One approved communication channel integration, subject to provider
    approval.

-   Order-completion stop condition and suppression logic.

-   Basic dashboard showing events, workflows and outcomes.

## 14.2 Defer until validation

-   Advanced AI agents that autonomously take sensitive actions.

-   Complex multi-touch attribution and predictive revenue claims.

-   Large-scale marketplace/multi-vendor functionality.

-   Every possible CMS or custom platform connector.

-   Native mobile apps, advanced loyalty and complex ERP features.

-   Unbounded workflow builder complexity.

## 14.3 Pilot acceptance criteria

-   A merchant can create an account and connect a test store.

-   Integration credentials are stored securely and can be revoked.

-   A valid event is received, tenant-scoped and visible in logs.

-   Duplicate events do not create duplicate workflow executions.

-   An eligible abandoned checkout can trigger a configured follow-up.

-   A completed order stops pending recovery messages.

-   Opt-out or ineligible consent prevents prohibited follow-up.

-   Failures are visible and retryable without uncontrolled duplicate
    messages.

-   Merchant can disconnect and understand what happens to retained
    data.

# 15. Suggested Development Roadmap

  -----------------------------------------------------------------------
  **Phase**               **Workstream**          **Deliverable / exit
                                                  condition**
  ----------------------- ----------------------- -----------------------
  0 -- Discovery          Code/technology review, Validated scope, user
                          merchant interviews,    journeys and
                          platform API review     integration feasibility

  1 -- Foundation         Tenant model, auth,     Secure merchant and
                          store records,          store setup
                          permissions, billing    
                          foundation              

  2 -- Integration        WooCommerce connector,  Verified event flow
                          custom SDK/API, event   from test stores
                          pipeline                

  3 -- Automation         Workflow triggers,      End-to-end order/cart
                          conditions, delays,     workflows pass tests
                          actions, stop rules     

  4 -- Engagement         WhatsApp/email adapter, Compliant message test
                          consent, templates,     and delivery visibility
                          delivery tracking       

  5 -- Intelligence       Dashboard, funnel       Metrics reconciled
                          metrics, recovery       against source orders
                          reporting               

  6 -- Pilot              Three or more real      Feedback, reliability
                          merchant pilots as an   metrics and
                          internal target         willingness-to-pay
                                                  evidence

  7 -- Expansion          Shopify app and         Second connector
                          additional custom       launched after first is
                          integrations            stable
  -----------------------------------------------------------------------

Timeline should be estimated only after the technology stack, team
capacity, provider approvals and integration complexity are confirmed.
The phase sequence is more important than promising a fixed launch date.

# 16. Go-to-Market & Customer Validation

## 16.1 Initial acquisition

-   Approach active online sellers with an existing store and visible
    manual follow-up processes.

-   Offer a guided integration assessment and demo using a test store.

-   Prioritize merchants who can provide technical access and permission
    for a controlled pilot.

-   Use existing DigiTechzo website, e-commerce and marketing
    relationships as potential introduction channels.

## 16.2 Validation targets (internal hypotheses)

  -----------------------------------------------------------------------
  **Activity**            **Suggested initial     **What it validates**
                          target**                
  ----------------------- ----------------------- -----------------------
  Prospect research       20--50 relevant         Audience availability
                          merchants               and problem patterns

  Discovery conversations 10--20                  Pain intensity and
                                                  current process

  Product demos           5--10                   Clarity of value and
                                                  integration objections

  Paid/committed pilots   3                       Willingness to adopt
                                                  and pay

  Pilot review            Weekly                  Reliability, outcomes
                                                  and missing
                                                  capabilities
  -----------------------------------------------------------------------

These are working targets for an initial experiment, not market
forecasts or guaranteed outcomes.

# 17. Key Risks & Mitigation

  -----------------------------------------------------------------------
  **Risk**                **Why it matters**      **Mitigation**
  ----------------------- ----------------------- -----------------------
  Incomplete cart         Anonymous or blocked    Combine SDK with
  tracking                browser activity may    server-side/cart
                          not be recoverable      integration; show
                                                  tracking coverage

  Missing customer        No eligible contact for Capture through
  identity/consent        follow-up               legitimate
                                                  checkout/account flows;
                                                  enforce channel
                                                  eligibility

  Order event delay       A reminder may send     Authoritative order
                          after purchase          webhooks, re-check
                                                  before send,
                                                  cancellation window

  Duplicate or            Repeated messages or    Event IDs, idempotency,
  out-of-order events     incorrect analytics     event timestamps and
                                                  reconciliation

  Third-party API changes Connector may break     Versioned adapters,
                                                  monitoring and
                                                  integration tests

  Messaging restrictions  Templates, consent or   Provider-approved
                          provider policy may     flows, suppression and
                          block sends             policy review

  Tenant data leakage     Severe privacy and      Tenant isolation tests,
                          trust failure           scoped access and audit
                                                  logs

  AI hallucinations       Incorrect product,      Ground AI on merchant
                          policy or order answers data, guardrails and
                                                  human handoff

  Overbuilt MVP           Slow launch and high    Prioritize one
                          cost                    connector and a small
                                                  set of valuable
                                                  workflows
  -----------------------------------------------------------------------

# 18. Key Product Metrics

  -----------------------------------------------------------------------
  **Metric**                          **Why measure it**
  ----------------------------------- -----------------------------------
  Visitor-to-signup conversion        Marketing effectiveness

  Signup-to-store-created/connected   Onboarding effectiveness

  Time to first successful event      Integration friction

  Time to first active automation     Activation and time-to-value

  Connected stores with healthy       Integration reliability
  status                              

  Workflow execution success rate     Automation reliability

  Message delivery and opt-out rates  Channel performance and customer
                                      experience

  Recovered-order match rate          Recovery workflow usefulness

  Merchant weekly active usage        Product engagement

  Paid conversion and churn           Commercial viability
  -----------------------------------------------------------------------

Metrics should be segmented by onboarding path, integration type,
merchant plan and store volume. Define each metric consistently before
using it in marketing claims.

# 19. Open Decisions Before Engineering Build

-   Which backend, frontend and database stack will power the unified
    SaaS?

-   Will the native Store Builder and external-store automation share
    one database model or use bounded services with common APIs?

-   Which WooCommerce plugin permissions and data fields are truly
    required for MVP?

-   Which WhatsApp Business solution/provider will be used, and how will
    merchant-owned numbers be onboarded?

-   What is the first supported custom website event contract and SDK
    language/runtime?

-   What data retention, export and deletion rules will apply?

-   What plan limits and billing units are sustainable after measuring
    real provider and infrastructure costs?

-   What support model will be offered when merchant developers need
    integration assistance?

# 20. Final Product Principle

DigiTechzo Commerce should be built around one unified commerce
intelligence and automation core, with multiple ways to connect to it.

New merchants use DigiTechzo to create and operate a store. Existing
merchants connect their current store through an official connector or
developer integration. Both groups can use eligible automation, customer
engagement and business intelligence features through a consistent
merchant experience.

The first proof of product value is not the number of features or
marketing pages. It is a real merchant successfully connecting a store,
receiving reliable events, activating a useful automation, seeing the
correct outcome and choosing to continue using the platform.

# Appendix A -- Suggested First Technical Deliverables

-   Product requirements document (PRD) and user journey diagrams.

-   Tenant/store/entity relationship model.

-   Integration connection state machine.

-   Event schema specification and versioning policy.

-   WooCommerce plugin specification.

-   Custom JavaScript SDK specification.

-   REST API and authentication specification.

-   Automation workflow and execution specification.

-   Consent, suppression and message-provider specification.

-   Security threat model and tenant-isolation test plan.

-   MVP acceptance test cases and pilot checklist.

# Appendix B -- Terminology

  -----------------------------------------------------------------------
  **Term**                            **Meaning**
  ----------------------------------- -----------------------------------
  Tenant                              A merchant organization using
                                      DigiTechzo Commerce

  Store                               A native DigiTechzo store or an
                                      external connected commerce store

  Connector                           Platform-specific integration
                                      component such as WooCommerce or
                                      Shopify

  SDK                                 Software Development Kit installed
                                      in a custom website

  Event                               A normalized record describing an
                                      action or state change

  Webhook                             A platform/server notification sent
                                      to DigiTechzo when an event occurs

  Workflow                            A configured automation sequence

  Idempotency                         Processing the same event/request
                                      safely without duplicating its
                                      effects

  Attribution                         A defined method for associating an
                                      order with an automation or
                                      campaign
  -----------------------------------------------------------------------
