**SERVER COST OPTIMIZATION  
& TENANT USAGE MANAGEMENT PLAN**

*Implementation directive for Claude Code*

**DigiTechzo Commerce — Shared SaaS infrastructure with merchant-level
resource protection**

# 1. Objective

Implement a practical resource-efficiency and tenant-usage management
layer for DigiTechzo Commerce. The platform is a multi-merchant SaaS
product: merchants use a shared application to operate independently
configured stores, including platform subdomains and their own connected
domains. The objective is to reduce avoidable infrastructure cost,
measure resource consumption, protect the shared platform from
noisy-neighbour usage, and make capacity limits visible and manageable.

This is an implementation plan for infrastructure efficiency and
operational controls. It is not a subscription pricing decision, a
promise of unlimited usage, or a redesign of the approved product
architecture.

# 2. Scope and non-negotiable boundaries

- Inspect the current repository and all existing DigiTechzo Commerce
  directives before implementation.

- Preserve the approved application architecture, modular boundaries,
  database design, tenant/store model, integrations, authentication,
  authorisation, security controls and deployment approach.

- Do not introduce microservices, a new database, a new queue/broker,
  Redis, a new cloud vendor or paid infrastructure solely because this
  document mentions optimisation. First inspect what already exists and
  justify any proposed addition.

- Do not hardcode subscription prices, usage overage rates, plan names,
  commercial margins, billing intervals, tax treatment or upgrade
  prices.

- Do not assume the previously discussed server capacity is the current
  production environment. Discover and document the actual runtime
  limits before making capacity claims.

- Do not weaken tenant isolation, data integrity, backups, payment
  integrity, security or reliability to reduce cost.

- Implement in small phases. If a required infrastructure service or
  permission is unavailable, report the dependency and propose options;
  do not silently create an external account or incur cost.

# 3. Shared application and tenant isolation

Use the existing shared-application model: one maintained application
serves multiple merchant tenants and their stores. Do not provision a
separate application/server for every merchant unless a future,
separately approved enterprise requirement demands it.

- Resolve tenant_id and store_id from authenticated server-side context;
  never trust tenant identifiers supplied only by the browser.

- Apply tenant/store scope to every database query, background job,
  cache key, object-storage path, search index, analytics query, export
  and AI context.

- Use server-side authorisation and database-level safeguards where
  supported. Frontend filtering is not a security boundary.

- Ensure one merchant's traffic, bulk imports, reports or background
  work cannot consume all shared worker/database capacity.

- Support platform subdomains and merchant-owned custom domains through
  the existing routing/domain design. Domain routing must resolve to the
  correct tenant/store without cross-tenant leakage.

# 4. Media storage, optimisation and delivery

Product images and other merchant media should not be stored as the
primary source on the application server's local disk. Use an
appropriate object-storage service already approved or configured for
the project, with CDN delivery where available.

- Store media using tenant/store-scoped object keys and private upload
  permissions; prevent path guessing and cross-tenant access.

- Use secure, size-limited uploads with MIME/type validation, file
  signature checks where practical, and safe image decoding.

- Generate responsive image variants and thumbnails; use WebP/AVIF when
  supported while preserving a safe fallback/original as required.

- Resize oversized images to sensible configured dimensions rather than
  delivering original high-resolution uploads to every storefront view.

- Serve images through a CDN or cache layer where available; set correct
  cache-control and immutable versioned asset URLs.

- Track stored bytes by tenant/store, including originals and generated
  variants. Avoid counting the same object repeatedly.

- Define retention and cleanup for abandoned uploads, replaced assets
  and orphaned derivatives. Never delete media still referenced by
  products or orders.

- Keep storage provider, CDN and transformation settings configurable;
  do not bind business logic to one unapproved vendor.

# 5. Resource measurement and usage ledger

Create a reliable, auditable usage measurement layer. Separate observed
technical consumption from commercial billing. Usage collection must not
itself create excessive database load.

| Resource             | What to measure                                                  | Suggested measurement method                                                                        |
|----------------------|------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------|
| Product catalogue    | Active products, variants, total catalogue records               | Tenant/store counters; update on committed create/update/delete operations; periodic reconciliation |
| Media storage        | Bytes stored, object count, derivative bytes                     | Object-storage metadata/events or scheduled aggregation; tenant/store ownership tags                |
| Bandwidth / delivery | Bytes delivered, request counts where available                  | CDN/storage provider metrics or available edge logs; label estimates and measurement window         |
| Orders               | Order count and order-processing events                          | Transactional application events; define date window and treatment of cancelled/test orders         |
| API usage            | Requests by tenant, endpoint class and outcome                   | Rate-limited counters/aggregated metrics; avoid storing sensitive payloads                          |
| Background jobs      | Jobs queued/completed/failed, runtime, retries                   | Queue/worker instrumentation with bounded metric cardinality                                        |
| Database load        | Query latency, slow queries, connection pressure, storage growth | Platform-level monitoring; tenant attribution only where safe and practical                         |
| Platform capacity    | CPU, RAM, disk, process count, queue depth, errors               | Host/runtime metrics independent of individual merchant billing                                     |

Usage records should include tenant/store, resource type, measured
quantity, unit, measurement window, source, recorded_at and whether the
value is exact, estimated or reconciled. Use idempotent aggregation so
retries do not double-count.

# 6. Product and storefront performance

- Use pagination or cursor-based pagination for catalogue, orders,
  customers and other growing collections.

- Fetch only fields needed by the current view; avoid loading all
  product records or large media payloads on each page.

- Add indexes based on actual query patterns and inspect query plans
  before adding or changing indexes.

- Use caching for safe, frequently read storefront data such as
  published catalogue/configuration, with clear invalidation on updates.

- Cache keys must include tenant/store and relevant
  locale/currency/visibility context. Never share private
  customer-specific data across tenants.

- Use database connection pooling and bounded concurrency appropriate to
  the actual host capacity.

- Apply request validation, sensible payload limits, rate limits and
  protection against abusive automated traffic.

- Use search infrastructure only if actual scale requires it; do not
  introduce a heavyweight search service prematurely.

# 7. Background jobs and workload control

Notifications, email, reports, imports, image processing, integration
sync and automations must run through the project's existing
background-processing approach where available. Keep execution bounded
and observable.

- Set explicit maximum worker concurrency and job timeouts based on
  measured CPU/RAM limits.

- Use bounded queues, per-tenant fairness or quotas, and back-pressure
  so one tenant cannot starve all others.

- Use retry policies with exponential backoff and jitter; cap attempts
  and route exhausted jobs to a visible failed/dead-letter state
  supported by the existing design.

- Make jobs idempotent. Use stable job/event identifiers to prevent
  duplicate emails, duplicate sync writes or repeated side effects.

- Batch work where safe, and avoid unbounded fan-out for bulk product
  imports or campaign sends.

- Schedule expensive reports and reconciliation away from peak traffic
  where practical.

- Expose job state truthfully: queued is not completed; partial
  completion and failure must remain visible.

# 8. Merchant usage dashboard and alerts

Provide a compact usage view in the merchant administration area,
subject to the existing UI/navigation specification.

- Show current usage and configured allowance for each applicable
  resource: product count, media storage, bandwidth (if measurable), API
  usage and other approved limits.

- Show the measurement period and whether a metric is exact, estimated
  or delayed.

- Use clear progress indicators and neutral warning states at
  configurable thresholds, for example an early heads-up and a
  near-limit alert. Threshold values must be configuration, not
  hardcoded commercial promises.

- Explain what happens at a limit and provide a relevant next step:
  clean up media, optimise images, review usage, contact support or
  request an approved plan change.

- Notify the merchant through supported channels only where configured
  and consented; avoid alert spam by deduplicating and rate-limiting
  notifications.

- Do not show provider infrastructure metrics or another merchant's
  usage in the merchant-facing dashboard.

# 9. Limit enforcement and upgrade/add-on readiness

Build configurable entitlement and limit enforcement so commercial
limits can be approved later without rewriting application logic. Do not
invent prices or automatically charge for excess usage.

- Represent plan allowances and resource limits as
  configuration/entitlements, not scattered hardcoded checks.

- Check limits server-side before resource-consuming actions such as
  adding products, uploading media, creating staff accounts or
  initiating high-volume jobs.

- Use a safe, feature-specific response when a limit is reached. Explain
  the limit and preserve existing merchant data.

- Do not block customer checkout, order access, payment confirmation,
  order fulfilment or access to existing data merely because a
  catalogue/media quota is reached.

- Where safe, allow read and export access even when creation limits are
  reached. Never silently delete or overwrite merchant content.

- Provide an upgrade/add-on request path or a clear contact/support
  action. Actual purchase, billing and price presentation must use a
  separately approved commercial specification.

- Support temporary administrative overrides with reason, actor, scope,
  expiry and audit log.

- Keep plan limit changes backward-compatible and test boundary
  conditions, concurrent requests and race conditions.

# 10. Platform administrator cost and capacity view

- Show overall infrastructure health: CPU, memory, disk, process usage,
  database connections/latency, queue depth, error rates and available
  bandwidth/storage metrics.

- Show tenant-level resource consumption and identify outliers, spikes
  and unusually high job/API usage.

- Allow filtering by tenant/store, resource, date range and severity,
  subject to platform-admin permissions.

- Show top consumers as operational diagnostics, not as a public ranking
  or automatic penalty.

- Provide configurable alert thresholds for platform capacity and
  resource spikes.

- Record administrative actions and overrides in an audit log.

- Do not expose infrastructure secrets, raw provider credentials or
  sensitive customer data in the dashboard.

# 11. Monitoring, logging, backup and operational safeguards

- Measure actual runtime limits and baseline normal CPU, RAM, disk,
  process, database and queue usage before capacity planning.

- Use structured, bounded logs with rotation and retention. Do not log
  passwords, tokens, payment credentials or unnecessary personal data.

- Set alerts for disk pressure, memory pressure, repeated restarts,
  database saturation, queue backlog, error spikes and backup failures.

- Define backup frequency, retention and restore verification in line
  with the existing approved operational policy.

- Track storage growth and clean only verified temporary/orphaned files.

- Keep health checks lightweight and avoid frequent polling that creates
  avoidable load.

- Load-test representative workflows before increasing merchant limits
  or making capacity claims.

# 12. Capacity testing and rollout gates

1.  Establish a baseline with the actual application, database, runtime
    and hosting limits.

2.  Create realistic test scenarios: storefront browsing, catalogue
    search, product images, concurrent carts/checkouts, order creation,
    admin catalogue edits, bulk imports and background notifications.

3.  Test a range of catalogue sizes and traffic patterns; do not treat
    product count as a substitute for concurrent traffic.

4.  Measure response latency, error rate, CPU, memory, database
    connections, disk growth, queue delay and external storage/CDN
    consumption.

5.  Test noisy-neighbour behaviour by generating high activity in one
    test tenant while checking normal service for other tenants.

6.  Test limit boundaries, concurrent uploads/product creation,
    duplicate events, retries and failed background jobs.

7.  Set merchant-facing allowances only after the test results and
    actual infrastructure economics are reviewed.

8.  Do not state a maximum safe merchant count until repeatable
    load-test evidence supports it.

# 13. Suggested implementation sequence

9.  **Phase 0 — Discovery and baseline —** Inspect repository,
    hosting/runtime, database, storage, CDN, queues, monitoring and
    current tenant model. Produce a dependency map and baseline report.
    No architectural changes.

10. **Phase 1 — Quick efficiency wins —** Implement pagination, query
    review, upload validation/limits, image resizing and caching
    improvements using existing infrastructure.

11. **Phase 2 — Tenant usage measurement —** Add idempotent usage
    aggregation and tenant/store resource counters for product records,
    media storage, orders and measurable API/job usage.

12. **Phase 3 — Workload protection —** Configure rate limits, bounded
    workers, job timeouts, retries, per-tenant fairness and
    back-pressure.

13. **Phase 4 — Visibility and alerts —** Add merchant usage view,
    platform-admin capacity view and configurable threshold alerts.

14. **Phase 5 — Entitlement enforcement —** Add configurable server-side
    limits and safe limit behaviour; keep commercial rates and upgrade
    prices unset pending approval.

15. **Phase 6 — Load testing and rollout —** Run performance, isolation,
    boundary and recovery tests. Recommend evidence-based starter limits
    and capacity actions.

# 14. Acceptance criteria

- [ ] All merchant stores continue to run through the approved shared
  application model.

- [ ] Tenant/store isolation is enforced server-side across database,
  media, cache, jobs, analytics and domain routing.

- [ ] Product media is not dependent on application-server local disk as
  its primary storage location.

- [ ] Images are validated, resized/optimised and delivered efficiently
  through the configured storage/CDN path.

- [ ] Growing lists use pagination and relevant database query patterns
  are measured and optimised.

- [ ] Background workers and queues have explicit bounded resource
  controls and observable job states.

- [ ] Usage measurement is tenant-aware, idempotent and distinguishes
  exact, estimated and reconciled values.

- [ ] Merchants can see relevant usage and actionable threshold warnings
  without seeing other tenants' information.

- [ ] Platform admins can identify infrastructure pressure and
  tenant-level outliers with appropriate permissions.

- [ ] Usage limits are configurable and enforced server-side without
  silently deleting data or blocking essential existing order/payment
  operations.

- [ ] No unapproved prices, overage charges, vendor subscriptions or
  infrastructure upgrades have been introduced.

- [ ] Load, concurrency, tenant-isolation, limit-boundary and recovery
  tests have been run and results documented.

- [ ] Existing architecture, business logic, security, backup and
  payment integrity requirements remain intact.

# 15. Required Claude Code delivery report

- Actual hosting/runtime limits discovered and baseline measurements.

- Existing storage, CDN, database, cache and background-job components
  found in the repository.

- Changes made by phase, including files/modules/components affected.

- Usage metrics implemented, their measurement source and accuracy
  classification.

- Tenant isolation and noisy-neighbour safeguards tested.

- Load-test scenarios, observed throughput/latency/resource use and
  known limits.

- Any external services, credentials, permissions, costs or founder
  approvals still required.

- Unimplemented items, risks and recommended next steps.

- Explicit confirmation that no unapproved architecture, pricing or
  infrastructure decisions were made.

# 16. Initial instruction to Claude Code

> *Read this Server Cost Optimization & Tenant Usage Management Plan
> together with all existing DigiTechzo Commerce project directives.
> Treat it as an additional implementation directive only. First inspect
> the repository and discover the actual hosting/runtime limits and
> existing database, storage, CDN, cache, queue and monitoring
> components. Produce a concise baseline and phased implementation plan
> before changing code. Preserve the approved architecture, tenant/store
> model, business logic, security and deployment approach. Prioritise
> shared-application efficiency, externalised and optimised media
> storage, efficient database access, bounded background jobs,
> tenant-aware usage measurement, merchant usage visibility,
> platform-admin monitoring and configurable safe limits. Do not invent
> merchant prices, overage charges, plan allowances or maximum merchant
> capacity. Do not add paid infrastructure or new architectural services
> without presenting the reason, cost implications and obtaining founder
> approval. Implement incrementally, run relevant tests and load tests,
> and report results in simple non-technical language.*

Document status: Implementation directive. Commercial plan limits,
pricing, overage policy and infrastructure procurement remain separate
decisions requiring explicit approval.
