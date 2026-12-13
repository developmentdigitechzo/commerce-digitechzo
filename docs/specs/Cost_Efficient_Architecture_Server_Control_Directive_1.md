**DIGITECHZO COMMERCE**

**COST-EFFICIENT ARCHITECTURE\
& SERVER RESOURCE CONTROL DIRECTIVE**

*Claude Code implementation brief to minimize infrastructure spend
without compromising essential reliability*

**PRODUCT: DigiTechzo Commerce\
**BRAND: Commerce, Connected.\
VERSION 1.0 \| DECEMBER 2026

# 1. Purpose and Non-Negotiable Objective

Claude: build and operate DigiTechzo Commerce with the lowest practical
recurring server and infrastructure cost. Avoid unnecessary hosting
upgrades, always-on services, heavy dependencies, duplicated
infrastructure and expensive per-request processing. Cost control is a
core product and architecture requirement, not an optimization to
consider only after launch.

The objective is not simply to choose the cheapest server. The objective
is to minimize total cost per active merchant and per successful
business operation while maintaining acceptable security, data
integrity, responsiveness and recovery capability. Do not save money by
removing essential backups, tenant isolation, authentication, monitoring
or safe payment/message handling.

Use this directive with the DigiTechzo Commerce Master Plan, Global
Brand Positioning Directive, UI & User Navigation Specification,
Visibility of System Status Specification and AI Agent Execution
Directive. Inspect the actual repository and hosting environment before
recommending changes.

# 2. Known Starting Resource Constraint

The currently recorded hosting environment has the following stated
limits. Treat these as a baseline to verify, not as guaranteed current
specifications:

  -----------------------------------------------------------------------
  Resource                Recorded limit          Design implication
  ----------------------- ----------------------- -----------------------
  Physical RAM            1 GB                    Keep application memory
                                                  footprint low; avoid
                                                  heavy background
                                                  services and local AI
                                                  models.

  Virtual memory          1 GB                    Do not rely on swap as
                                                  a substitute for
                                                  sufficient RAM; monitor
                                                  memory pressure and
                                                  disk I/O.

  CPU                     1 core / 100%           Avoid CPU-heavy
                                                  synchronous tasks,
                                                  large concurrent
                                                  workers and expensive
                                                  analytics queries.

  Disk                    29.3 GB                 Control logs, uploads,
                                                  caches, database
                                                  growth, backups and
                                                  temporary files.

  Process limit           100                     Avoid excessive worker
                                                  processes, separate
                                                  daemons and unnecessary
                                                  services.
  -----------------------------------------------------------------------

Claude must verify the actual hosting plan, runtime, database location,
storage and current resource use. Do not silently assume these limits
are unchanged or purchase a larger plan.

# 3. Architecture Principles for Low Operating Cost

-   Prefer a modular monolith over microservices for the MVP. Keep clear
    internal modules and boundaries without deploying many independently
    hosted services.

-   Reuse the audited Zuhi Hijabs codebase only after rights
    confirmation and read-only technical audit. Do not rewrite working
    modules without evidence that a rewrite is necessary.

-   Use one primary application deployment where practical. Avoid
    separate servers for frontend, API, workers, scheduler and admin
    unless measurement proves a need.

-   Use the existing database if it is suitable and secure after audit.
    Avoid introducing multiple databases, caches, message brokers or
    search clusters without a demonstrated requirement.

-   Use lightweight, supported dependencies and remove unused packages.
    Avoid heavy frameworks or libraries solely for fashionable
    architecture.

-   Prefer database-backed queues or the simplest reliable job mechanism
    supported by the existing stack. Add Redis or a dedicated broker
    only if measured throughput or reliability requires it.

-   Run scheduled work at controlled intervals and batch it. Avoid
    frequent polling, per-customer cron jobs and tight infinite loops.

-   Use external APIs for AI or messaging only when the feature requires
    them, with strict usage controls and explicit cost accounting. Do
    not deploy local language models on the constrained server.

-   Keep native store operations and external store integrations in the
    same application architecture where practical; do not duplicate
    business logic.

-   Design for horizontal/vertical scaling later, but do not provision
    future scale before real usage justifies it.

# 4. MVP Scope: What to Build First

  -----------------------------------------------------------------------
  Priority                Build now               Defer until justified
  ----------------------- ----------------------- -----------------------
  P0 --- Foundation       Tenant/store isolation, Microservices,
                          authentication, core    multi-region
                          commerce, secure        deployment, complex
                          integration             event streaming, data
                          credentials, reliable   warehouse.
                          event intake, basic     
                          logs and backups.       

  P1 --- Useful MVP       WooCommerce connector,  All integrations
                          limited workflow        simultaneously,
                          engine, essential       advanced BI, large
                          merchant dashboard,     workflow marketplace.
                          usage tracking and one  
                          messaging provider      
                          integration.            

  P2 --- After validation Custom SDK/API, better  High-volume real-time
                          monitoring, more        analytics, complex AI
                          automation templates    agents, advanced search
                          and carefully selected  infrastructure.
                          analytics improvements. 

  P3 --- Proven scale     Add worker capacity,    Premature Kubernetes,
                          caching, database       multi-region clusters,
                          tuning, dedicated queue redundant enterprise
                          or separate services    infrastructure.
                          based on bottleneck     
                          evidence.               
  -----------------------------------------------------------------------

Do not build every feature in the master plan at once. Prioritize a
small, reliable end-to-end merchant journey and validate paid demand
before adding infrastructure.

# 5. Explicitly Avoid Unless Approved and Proven Necessary

-   Local AI model hosting, model training or GPU instances.

-   Kubernetes, service mesh, multiple microservices and separate
    infrastructure for each module.

-   Always-on Redis, Kafka, Elasticsearch/OpenSearch or other
    infrastructure-heavy components without measured need.

-   Multiple databases or duplicate storage systems for the same data.

-   Unbounded background workers, high concurrency defaults or frequent
    scheduled polling.

-   Expensive analytics pipelines, continuous full-table scans and
    unindexed reporting queries.

-   Large frontend bundles, unnecessary client libraries and oversized
    image/video assets.

-   Paid observability, AI, email, WhatsApp or storage services without
    cost estimates, quotas and founder approval.

-   Automatic server-plan upgrades or autoscaling rules that can create
    unbounded charges.

# 6. Application Performance and Resource Controls

## 6.1 Memory and process management

-   Measure baseline memory usage for the web process, database and any
    worker process before enabling new services.

-   Keep worker count and concurrency low and configurable. Start with
    the minimum that safely handles expected jobs.

-   Use bounded job batches and release memory after each batch.

-   Set timeouts and memory-safe limits for imports, exports, uploads,
    image processing and API requests.

-   Do not load entire product catalogs, order histories or customer
    datasets into memory; paginate and stream where supported.

-   Use lazy loading and avoid loading unused modules or large datasets
    on every request.

-   Monitor memory peaks and out-of-memory restarts; document safe
    operating limits.

## 6.2 CPU and database

-   Profile slow endpoints and queries before optimizing. Add indexes
    based on observed query patterns and tenant/store access paths.

-   Paginate large lists and use bounded date ranges for reports.

-   Use summary tables or cached aggregates only when repeated expensive
    queries are measured; define refresh and invalidation rules.

-   Use database connection pooling or conservative connection limits
    appropriate to the database and hosting environment.

-   Move slow, non-interactive work to controlled background jobs rather
    than blocking user requests.

-   Prevent N+1 queries, unbounded joins and repeated per-row API calls.

-   Apply rate limits and request size limits to public APIs and event
    ingestion.

## 6.3 Disk and storage

-   Set retention and rotation policies for application logs, audit
    logs, temporary exports and failed job payloads.

-   Do not store duplicate copies of uploaded assets unless required.
    Compress and resize images safely.

-   Use object storage only when volume and cost justify it; compare
    storage, request and egress charges before adoption.

-   Set upload type/size limits and cleanup abandoned temporary files.

-   Monitor database size, uploads, logs and backup footprint. Alert
    before disk capacity becomes critical.

-   Keep backups separate from the application server where feasible;
    verify restore capability.

# 7. Background Jobs and Automation Cost Control

-   Use a shared, bounded job runner for event processing, sync,
    messaging and automation where architecture permits.

-   Deduplicate events and use idempotency keys so retries do not create
    duplicate messages or actions.

-   Batch sync operations and respect external provider rate limits.

-   Use exponential backoff with a maximum retry count; move repeated
    failures to a visible failed/dead-letter state rather than retrying
    forever.

-   Schedule low-priority jobs during quieter periods where practical.

-   Do not poll external platforms continuously when webhooks are
    available and reliable.

-   Use webhooks as the primary event source where supported; use
    low-frequency reconciliation to detect missed events.

-   Set per-tenant job quotas, rate limits and concurrency caps so one
    merchant cannot consume all shared resources.

-   Expose queue depth, oldest job age, failure rate and processing
    latency to platform administrators.

-   Do not send messages or execute consequential actions from a retry
    unless state, consent and idempotency checks pass.

# 8. AI, Messaging and Third-Party API Spend

  -----------------------------------------------------------------------
  Cost area                           Required controls
  ----------------------------------- -----------------------------------
  AI API usage                        Use AI only for tasks where it adds
                                      value; use smaller/cheaper models
                                      for simple classification or
                                      summaries where quality is
                                      sufficient; cap tokens, context
                                      size and calls per tenant.

  AI prompt/data size                 Send only the minimum relevant
                                      data. Avoid passing full order
                                      histories or entire catalogs when a
                                      focused record or summary is
                                      enough.

  Caching                             Cache repeatable, non-sensitive AI
                                      outputs only where safe, with clear
                                      expiry and tenant-scoped keys.

  WhatsApp/SMS/email                  Track provider cost by tenant,
                                      channel and message category.
                                      Enforce opt-in, template rules,
                                      frequency caps and plan quotas.

  External platform APIs              Batch requests, obey rate limits,
                                      use webhooks and avoid redundant
                                      sync calls.

  Maps/search/other APIs              Do not integrate unless required by
                                      a validated product use case; track
                                      per-request cost.

  Usage limits                        Set plan-level quotas, alerts and
                                      hard/soft limits before enabling
                                      metered features.
  -----------------------------------------------------------------------

Do not promise unlimited AI or messaging usage in a low-cost
subscription. Make pass-through provider charges or usage-based
allowances clear to merchants. Do not subsidize high-usage tenants
unknowingly.

# 9. Multi-Tenant Fair-Use and Cost Isolation

-   Measure usage by tenant and store: API requests, events, jobs,
    messages, AI calls, storage and data volume.

-   Enforce per-tenant rate limits, concurrency limits, event quotas and
    message/AI allowances.

-   Prevent noisy-neighbour behaviour: one merchant\'s import, webhook
    flood or automation loop must not starve all other tenants.

-   Use fair scheduling or queue prioritization where supported.

-   Set alert thresholds for unusual spikes and abuse patterns.

-   Provide transparent usage dashboards and notify merchants before
    approaching plan limits.

-   Do not let a tenant exceed limits in a way that creates unbounded
    third-party or infrastructure cost.

# 10. Monitoring and Cost Visibility

Use lightweight monitoring appropriate to the current environment. Start
with existing hosting metrics and structured application logs before
purchasing a large observability stack.

-   Track CPU, memory, disk, process count, database size and connection
    usage.

-   Track request volume, latency, error rate and slow endpoints.

-   Track queue depth, oldest job age, job duration, retries and
    failures.

-   Track integration API usage, webhook failures and sync volume.

-   Track AI tokens/calls, message volume and provider spend by tenant.

-   Track backup size, retention and restore test results.

-   Set budget alerts and resource thresholds. Avoid alert noise; alert
    on actionable risk.

-   Provide a monthly cost report: fixed infrastructure, variable
    provider costs, usage by tenant and cost per active merchant.

  -----------------------------------------------------------------------
  Metric                              Initial control approach
  ----------------------------------- -----------------------------------
  CPU                                 Alert on sustained high
                                      utilization; profile the route/job
                                      causing it before scaling.

  RAM                                 Track peak and baseline usage;
                                      investigate leaks and worker spikes
                                      before adding memory.

  Disk                                Alert at agreed capacity
                                      thresholds; rotate logs and clean
                                      temporary data.

  Database                            Track size, slow queries,
                                      connections and backup growth.

  Queue                               Alert on increasing backlog and
                                      oldest job age.

  External spend                      Set provider quotas and monthly
                                      budget alerts.

  Unit economics                      Calculate infrastructure + provider
                                      cost per active store/merchant.
  -----------------------------------------------------------------------

# 11. Security, Reliability and Cost Must Be Balanced

-   Never remove tenant isolation, authorization, webhook verification,
    encryption, backups or audit controls to reduce cost.

-   Do not place production secrets in source code, logs or AI prompts.

-   Use least-privilege service credentials and rotate/revoke
    credentials when required.

-   Keep a tested backup and restore process; an untested backup is not
    sufficient.

-   Use safe database migrations and rollback plans.

-   Use health checks and error monitoring proportionate to the
    product\'s criticality.

-   Do not rely on a single low-cost server as the only copy of
    production data.

-   Use staging/test environments economically, but never test
    destructive changes against production.

# 12. Cost Approval and Spending Guardrails

Claude must not incur new recurring or usage-based costs without
explicit founder approval.

-   Before recommending a paid service, state the problem it solves,
    free/current alternative, monthly fixed cost, variable cost drivers,
    expected usage and lock-in/exit considerations.

-   Before any infrastructure upgrade, show measured resource evidence
    and the smallest viable upgrade option.

-   Do not enable autoscaling, paid add-ons, premium APIs or new
    external providers by default.

-   Use free tiers only after checking their limits, production
    suitability, data terms and risk of surprise charges.

-   Do not hardcode a budget amount. Ask the founder to set a monthly
    ceiling if one has not been approved.

-   Implement budget alerts and usage caps wherever the provider
    supports them.

-   Require approval before any action likely to exceed the approved
    budget.

# 13. Scaling Triggers: Upgrade Only With Evidence

Do not scale because a future large customer might arrive. Scale when
measured evidence shows that the current system cannot meet agreed
service expectations.

  -----------------------------------------------------------------------
  Observed signal                     First response before buying more
                                      infrastructure
  ----------------------------------- -----------------------------------
  High CPU                            Profile slow queries, synchronous
                                      work, inefficient loops and job
                                      concurrency.

  High memory                         Find leaks, oversized payloads, too
                                      many workers and unnecessary
                                      services.

  Disk pressure                       Rotate logs, remove temporary
                                      files, review retention and move
                                      suitable assets/backups off-server.

  Database slowdown                   Inspect query plans, indexes,
                                      connection limits and pagination.

  Queue backlog                       Tune batch size and worker
                                      concurrency; measure whether a
                                      dedicated worker host is justified.

  API/provider limits                 Batch requests, use webhooks,
                                      reduce redundant calls and
                                      negotiate/plan quota.

  Growing merchant count              Measure per-tenant resource use and
                                      cost before selecting a scaling
                                      model.
  -----------------------------------------------------------------------

If an upgrade is genuinely required, present a short comparison of the
current configuration, measured bottleneck, smallest upgrade, estimated
monthly cost and expected benefit. Wait for approval.

# 14. Claude Code Execution Checklist

1.  Audit current hosting, framework, database, processes, scheduled
    jobs, external services and actual monthly invoices where available.

2.  Measure baseline CPU, memory, disk, database size, request latency
    and job volume.

3.  Map each proposed DigiTechzo Commerce feature to its likely
    infrastructure and third-party cost.

4.  Create a cost register with fixed, variable and per-tenant cost
    categories.

5.  Classify architecture choices as required now, optional later or not
    justified.

6.  Propose a low-resource modular-monolith deployment plan compatible
    with the audited stack.

7.  Implement resource limits, pagination, bounded jobs, retention, rate
    limits and usage metering.

8.  Add cost and capacity visibility to the platform admin area.

9.  Run load tests representative of the expected MVP and report the
    bottlenecks.

10. Document scaling triggers, backup/restore procedures and a monthly
    cost review process.

# 15. Acceptance Criteria

-   The MVP runs on the smallest verified suitable infrastructure
    without avoidable extra services.

-   No local AI model or GPU infrastructure is deployed.

-   Worker count, job batch sizes, retries, request sizes and API usage
    are bounded.

-   Tenant-level usage and variable third-party costs can be measured.

-   Logs, temporary files, uploads and backups have documented
    retention/capacity controls.

-   Essential security, tenant isolation, backups and recovery are
    preserved.

-   No paid service, recurring subscription or infrastructure upgrade is
    activated without approval.

-   Load tests and resource measurements support the chosen deployment
    configuration.

-   Known resource limits and upgrade triggers are documented in plain
    language.

# 16. Master Prompt --- Paste into Claude Code

> You are the cost-efficiency and infrastructure resource-control lead
> for DigiTechzo Commerce. Follow this directive together with the
> Commerce Master Plan and all UI, brand, status-visibility and AI-agent
> execution documents.\
> \
> The founder needs very low recurring server and infrastructure spend.
> First inspect the actual hosting environment, repository, framework,
> database, process model, queues, cron jobs, storage and existing
> provider invoices/usage if accessible. Verify the previously recorded
> baseline (1 GB RAM, 1 GB virtual memory, 1 CPU core, 29.3 GB disk and
> 100 process limit) rather than assuming it is unchanged.\
> \
> Design the MVP for the smallest suitable footprint. Prefer a modular
> monolith, reuse suitable existing code, one primary database and
> bounded background processing. Do not introduce microservices,
> Kubernetes, Redis, Kafka, Elasticsearch, extra databases, GPU/local AI
> models or always-on services unless measured evidence proves they are
> necessary and the founder approves the cost.\
> \
> Measure before optimizing. Implement pagination, efficient queries,
> indexes based on evidence, bounded worker concurrency, batch
> processing, idempotent retries, webhook-first integrations, rate
> limits, tenant usage quotas, log rotation, file cleanup and data
> retention controls. Track CPU, memory, disk, database growth, queue
> backlog, external API usage and cost per active tenant.\
> \
> Use AI and messaging APIs only where needed. Cap tokens, context,
> calls and per-tenant usage. Do not offer unlimited usage without a
> cost model. Track variable provider charges and explain them
> transparently.\
> \
> Never reduce essential tenant isolation, authentication, security,
> backup/restore, webhook verification or audit controls to save money.
> Never purchase, enable or upgrade paid services without explicit
> founder approval. Before recommending an upgrade, show measured
> bottleneck evidence, the smallest viable option and its monthly cost.\
> \
> Start with an infrastructure audit and cost register. Then propose a
> lean MVP deployment and implementation plan. Make routine low-risk
> optimizations independently, test them, and report resource usage and
> cost implications in plain language. Do not claim the system is
> low-cost until measurements support that claim.

# 17. Final Principle

Build lean, measure continuously and scale only when real usage requires
it. DigiTechzo Commerce should deliver a premium global product
experience without carrying unnecessary infrastructure cost. The right
architecture is not the most complex architecture; it is the simplest
architecture that safely meets the product\'s real requirements.
