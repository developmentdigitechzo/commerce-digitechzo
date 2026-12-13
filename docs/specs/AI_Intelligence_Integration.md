**DIGITECHZO COMMERCE**

AI Intelligence Integration  
& Usage Management Specification

Provider orchestration • Merchant-level usage tracking • Cost governance

*Implementation document for the DigiTechzo Commerce engineering team
and Claude Code*

# 1. Purpose

This specification defines how AI capabilities will be integrated into
DigiTechzo Commerce using external AI model providers, how requests will
be routed, and how usage, cost, limits and merchant-level consumption
will be recorded and controlled. It is an implementation directive for
the existing DigiTechzo Commerce SaaS project. The engineering team must
inspect the current repository and architecture before changing code,
then integrate this capability without disrupting existing modules.

The objective is to make AI a shared platform capability: product
features can call a common AI layer, while the platform maintains
provider flexibility, reliable usage accounting, security, and clear
merchant-level usage visibility.

# 2. Scope

## Included

- Integrate OpenAI, Anthropic Claude and Google Gemini through their
  official APIs, subject to valid account access, provider terms and
  available models.

- Create a provider-independent AI service layer and model-routing
  mechanism.

- Support task-based model selection, configurable provider priorities
  and controlled fallback.

- Record AI usage per tenant, store, user, feature, provider, model and
  request.

- Calculate provider-side cost using current provider
  pricing/configuration and actual usage metadata where available.

- Provide merchant-facing AI usage visibility and platform-admin
  cost/usage monitoring.

- Support plan-configurable included allowances, usage limits and
  optional additional usage billing/credit mechanisms without defining
  commercial prices in this document.

- Add budget controls, alerts, rate limits, retries, error handling and
  provider health monitoring.

- Protect merchant data, credentials and prompts through server-side
  controls and configurable data handling.

## Out of scope for this document

- Subscription plan names, subscription prices, AI credit prices, top-up
  prices, margin targets or profit forecasts.

- A commitment to use all providers for every request or to call
  multiple providers in parallel by default.

- Training or fine-tuning proprietary foundation models, hosting local
  LLMs or deploying GPU infrastructure.

- Unrestricted autonomous AI actions that can issue refunds, change
  orders, make payments, delete data or contact customers without policy
  checks and required approval.

# 3. Core Architecture

Implement a shared AI layer between DigiTechzo Commerce modules and
external model providers. Product modules must not call provider SDKs
directly.

| **Layer**                       | **Responsibility**                                                                                                 | **Key rule**                                                                                                  |
|---------------------------------|--------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------|
| Commerce / AI features          | Product content, support, insights, search assistance, recommendations and merchant copilot.                       | Call the shared AI service; do not embed provider keys or provider-specific code.                             |
| AI gateway / service            | Authentication, tenant context, policy checks, prompt assembly, model routing, retries and response normalization. | Enforce tenant context and feature permissions server-side.                                                   |
| Model router                    | Select provider/model based on task, quality needs, cost policy, availability and configured limits.               | Use one selected provider per request unless a documented fallback or evaluation workflow requires otherwise. |
| Provider adapters               | OpenAI, Anthropic Claude and Google Gemini request/response handling.                                              | Keep adapters isolated and replaceable; use official APIs and current supported SDK/API versions.             |
| Usage & cost ledger             | Record tokens/units, provider/model, feature, tenant, store, status and estimated/actual cost.                     | Persist usage records; do not rely only on transient application logs.                                        |
| Billing / entitlement interface | Check included allowance, available credits or permitted additional usage and report billable consumption.         | Separate usage metering from commercial pricing configuration.                                                |

# 4. Provider Integration Requirements

## 4.1 OpenAI

- Implement an OpenAI adapter using the official API and supported
  authentication method.

- Keep model identifiers configurable; do not hardcode a model as
  permanently available.

- Capture usage metadata returned by the API, including input/output
  token counts and any other billable units applicable to the selected
  endpoint.

- Handle rate limits, timeouts, transient errors and provider-side
  failures with bounded retries.

## 4.2 Anthropic Claude

- Implement a Claude adapter using the official Anthropic API.

- Treat any promotional, subscription-linked or temporary credit
  allocation as non-guaranteed and separate from the platform's
  long-term cost model.

- Do not assume credits available through a personal or subscription
  account are automatically valid for commercial SaaS workloads; verify
  account terms, API billing eligibility and permitted use.

- Record actual API usage and cost independently of any temporary credit
  balance.

## 4.3 Google Gemini

- Implement a Gemini adapter using Google's official API and supported
  authentication.

- Maintain model and pricing configuration separately from application
  code.

- Review the selected API tier's data-use, retention and training terms
  before sending merchant or customer information.

- Do not route sensitive production data through a provider/tier unless
  its data handling is approved for that data category.

Provider pricing, model availability, free-tier eligibility, data-use
terms and API capabilities change. Claude Code must verify current
official provider documentation during implementation and record the
verification date. Do not hardcode assumed prices or treat promotional
credits as permanent.

# 5. AI Model Router

Create a central routing service that accepts a structured task request
and selects an eligible provider/model.

- Task categories should include (where enabled): text generation,
  structured extraction, classification, summarization, reasoning,
  product-content assistance, support assistance and analytics
  explanation.

- Routing rules must be configuration-driven and versioned. A task may
  specify quality tier, latency preference, allowed providers, data
  sensitivity and maximum cost.

- Use provider capability checks before dispatch. Do not send image,
  audio, structured-output or tool-use requests to a model that does not
  support the required capability.

- Fallback must be explicit, bounded and observable. Do not retry across
  providers in a way that duplicates consequential actions.

- Do not fan out the same request to all providers by default. Parallel
  evaluation is allowed only for an explicitly approved internal
  evaluation use case with a cost cap.

- Normalize provider responses into a common internal response format
  while preserving provider/model metadata and safe diagnostic details.

# 6. Merchant Context and Data Isolation

- Resolve tenant_id, store_id and authenticated user context on the
  server. Never trust tenant identifiers supplied only by the browser.

- Every AI request, prompt context retrieval, usage record, cache entry,
  file reference, result and background job must be scoped to the
  authorized tenant/store.

- Prevent cross-tenant retrieval, prompt-context leakage, cache
  collisions and usage attribution errors.

- Use least-privilege access to commerce data. An AI feature should
  receive only the fields required for its task.

- Redact or omit payment credentials, secrets, authentication tokens and
  unnecessary personal data from prompts and logs.

- Define retention and deletion behaviour for prompts, outputs and usage
  metadata in line with the platform's privacy policy and applicable
  provider terms.

# 7. Usage Metering and Cost Ledger

Every provider request must produce a durable usage record, including
failed or partially completed calls when billable usage may have
occurred.

| **Field**                                         | **Description**                                                                     |
|---------------------------------------------------|-------------------------------------------------------------------------------------|
| **request_id / idempotency_key**                  | Unique identifier to prevent duplicate metering and support traceability.           |
| **tenant_id / store_id / user_id**                | Server-resolved ownership and attribution context.                                  |
| **feature_key / task_type**                       | The DigiTechzo feature that initiated the request.                                  |
| **provider / model / API operation**              | Actual provider, model identifier and endpoint/operation used.                      |
| **requested_at / completed_at**                   | Request lifecycle timestamps.                                                       |
| **input_units / output_units**                    | Provider-returned token or other billable unit counts, where available.             |
| **provider_cost_estimate / provider_cost_actual** | Estimated cost before response and reconciled cost where provider data supports it. |
| **currency / pricing_version**                    | Currency and pricing configuration version used for calculation.                    |
| **status / error_category**                       | Succeeded, failed, timed out, rejected, partially completed or other defined state. |
| **fallback_from / fallback_to**                   | Provider routing history where fallback occurred.                                   |
| **metadata**                                      | Safe, non-sensitive operational metadata; never store raw secrets.                  |

Cost calculation must use a centrally maintained provider/model pricing
configuration with effective dates and versioning. When a provider
returns authoritative usage details, use them for reconciliation. If
exact cost cannot be determined, store an estimate and clearly mark it
as estimated rather than presenting it as an exact charge.

# 8. Merchant Usage and Billing Interface

Provide a merchant-facing AI Usage area that explains consumption in
plain language. This specification does not set prices or plan amounts;
all commercial values must be supplied through approved billing
configuration.

- Show current billing period, total AI usage, usage by feature and
  usage by provider/model where appropriate.

- Show included allowance, consumed amount and remaining allowance only
  when those values are configured for the merchant.

- Clearly distinguish included usage, additional billable usage, pending
  usage reconciliation and non-billable failed requests.

- Show alerts when a configured usage threshold is reached and explain
  what happens at the limit.

- Provide a usage history with date, feature, status and relevant usage
  units. Avoid exposing raw prompts or sensitive response content by
  default.

- Support a merchant-visible usage cap and an authorized setting for
  whether additional usage is blocked or allowed under the merchant's
  approved billing arrangement.

- Never silently convert a blocked request into paid overage. Any
  additional billing behaviour must follow the merchant's explicit
  authorization and applicable billing rules.

# 9. Platform Admin Controls

- Provider configuration and health status, with secrets stored only in
  approved server-side secret storage.

- Provider/model enablement, routing priorities, fallback rules and
  capability flags.

- Usage and cost dashboards by provider, model, tenant, store, feature
  and time period.

- Estimated versus reconciled cost, failed request volume, latency,
  rate-limit events and fallback frequency.

- Global and per-tenant usage limits, request rate limits and emergency
  provider disable controls.

- Pricing configuration management with effective dates, audit trail and
  change history.

- Manual usage reconciliation tools with permission checks and audit
  logs.

- No unrestricted access to merchant prompts, customer records or
  generated content; support access must be justified, limited and
  audited.

# 10. Limits, Reliability and Failure Handling

- Enforce per-tenant and global concurrency limits, request-size limits,
  timeouts and bounded retries.

- Use exponential backoff with jitter for retryable provider errors; do
  not retry permanent validation, permission or policy failures.

- Apply idempotency to usage records and any downstream actions.

- Use circuit breakers or temporary provider disablement when repeated
  failures threaten platform stability or cost.

- If a provider is unavailable and no approved fallback exists, return a
  clear recoverable error and preserve the user's work where possible.

- Do not report an AI task as completed until the provider response has
  been received, validated and persisted.

- Queue long-running tasks only where the product workflow supports
  queued execution; display truthful queued/in-progress/completed/failed
  states.

- Prevent runaway loops, recursive agent calls and uncontrolled tool
  invocation with explicit step, token, time and cost ceilings.

# 11. Security, Privacy and AI Governance

- Store provider API keys in server-side environment configuration or a
  dedicated secret manager. Never expose them in frontend bundles,
  browser storage, client logs or source control.

- Use separate credentials per environment where supported and
  rotate/revoke credentials safely.

- Review provider terms, data processing terms, retention settings and
  the selected API tier before production use.

- Classify data before sending it to a provider. Minimize
  personal/customer data and avoid sending payment data or secrets.

- Treat model output as untrusted input. Validate structured outputs and
  escape/sanitize content before rendering.

- Protect against prompt injection, data exfiltration, unauthorized tool
  calls and cross-tenant context contamination.

- Require explicit permission and, where applicable, human approval for
  consequential actions such as refunds, order edits, payment actions,
  customer messaging and destructive operations.

- Maintain audit records for provider configuration changes, usage limit
  changes, approvals and consequential AI actions.

# 12. Integration with Existing DigiTechzo Modules

AI must be introduced as a shared service that existing and future
product modules can adopt through stable internal interfaces.

| **Commerce area**    | **Potential AI capability**                                                 | **Integration rule**                                                                     |
|----------------------|-----------------------------------------------------------------------------|------------------------------------------------------------------------------------------|
| Products & catalogue | Product description assistance, attribute extraction, catalogue enrichment  | Merchant reviews and saves changes; no silent catalogue overwrite.                       |
| Customer support     | Support response suggestions, intent classification, conversation summaries | Respect access permissions and channel consent; human escalation remains available.      |
| Search & discovery   | Semantic query assistance and product discovery                             | Results must be scoped to the current store and available catalogue.                     |
| Analytics & insights | Natural-language summaries and explanations                                 | Ground insights in authorized data and show date/store scope.                            |
| Automations          | AI classification or content generation inside approved workflows           | Workflow policy, usage cap, stop conditions and approval rules apply.                    |
| Merchant copilot     | Guided answers about store operations and commerce performance              | Use permission-filtered tenant context and cite/identify underlying data where feasible. |

# 13. Implementation Sequence

**Phase 0 — Repository and architecture review**

> Inspect current codebase, existing modules, authentication, tenant
> model, queue/background jobs, billing/entitlement design, secret
> handling and current deployment constraints. Identify the safest
> integration points.

**Phase 1 — AI foundation**

> Define provider-neutral interfaces, request/response schema, tenant
> context contract, secret configuration, common error model and initial
> usage ledger.

**Phase 2 — Provider adapters**

> Implement and test OpenAI, Claude and Gemini adapters independently.
> Verify current official API docs, supported models, authentication,
> data-use terms and usage metadata.

**Phase 3 — Router and policies**

> Implement task-based routing, configurable model/provider selection,
> capability checks, fallback policy, rate limits and cost ceilings.

**Phase 4 — Metering and admin visibility**

> Persist usage records, calculate estimated/reconciled costs, add
> provider health and platform-admin reporting.

**Phase 5 — Merchant usage experience**

> Add merchant usage page, allowance/limit display, threshold alerts and
> authorized overage/credit integration points. Do not invent commercial
> prices.

**Phase 6 — Product module integration**

> Connect selected AI features through the shared AI service, starting
> with low-risk, high-value use cases.

**Phase 7 — Hardening and release**

> Run security, tenant-isolation, cost-control, failure, load and
> regression tests. Deploy only after explicit release approval.

# 14. Required Acceptance Tests

- A module can invoke the shared AI service without directly depending
  on a provider SDK.

- Each provider adapter passes authentication, success, malformed
  response, timeout, rate-limit and provider-error tests.

- Tenant A cannot view, query, infer or consume Tenant B's prompts,
  outputs, usage records or cost records.

- Every AI request is attributed to the correct tenant, store, user and
  feature.

- Usage is not double-counted when requests are retried, replayed or
  reconciled.

- Fallback records both the original and fallback provider and does not
  exceed configured cost or retry limits.

- Provider pricing changes can be applied through versioned
  configuration without code changes.

- Merchant usage limits are enforced server-side and cannot be bypassed
  through direct API calls.

- No additional billable usage occurs without the configured and
  authorized billing behaviour.

- Provider API keys and sensitive merchant data do not appear in
  frontend code, logs or error messages.

- AI failure does not corrupt commerce records or falsely mark an order,
  payment, message or workflow as completed.

- Admin and merchant usage views show consistent figures and distinguish
  estimates from reconciled costs.

# 15. Claude Code Execution Directive

You are implementing the AI Intelligence Integration and Usage
Management capability for DigiTechzo Commerce. First inspect the
existing repository and the approved product/business logic documents.
Do not assume the current stack, database schema, billing model or
tenant implementation. Do not perform a broad rewrite.

1.  Produce a short audit of the existing architecture and identify
    where the shared AI layer should integrate.

2.  Confirm the actual available AI provider accounts, API credentials,
    model access, billing status and official provider terms. Never
    assume a promotional credit is guaranteed or commercially usable.

3.  Propose the smallest safe implementation plan and identify any
    schema/API changes before coding.

4.  Implement the provider-neutral AI service, provider adapters, model
    router, usage ledger and controls in small tested increments.

5.  Use only current official provider documentation for API contracts,
    pricing, supported models and data-use terms. Record verification
    dates and keep prices configurable.

6.  Use the existing tenant/store security model; if it is incomplete,
    stop and report the required security foundation rather than
    building AI usage on unsafe isolation.

7.  Do not add commercial pricing, subscription amounts, credit pack
    prices or profit assumptions in this implementation. Read those
    values only from separately approved billing configuration when
    available.

8.  Do not expose a feature in the UI until its backend behaviour is
    implemented and verified.

9.  Ask the founder only for material decisions involving paid services,
    data handling, commercial billing policy, customer impact or
    irreversible production changes.

# 16. Definition of Done

- The shared AI service supports the approved provider adapters through
  a stable internal interface.

- Routing, fallback and provider selection are configurable and
  observable.

- Usage and cost records are persisted and correctly tenant-scoped.

- Merchant and platform-admin usage views display truthful data.

- Limits, alerts, error handling and emergency controls work
  server-side.

- Security, privacy, provider terms and tenant-isolation checks are
  documented and tested.

- Relevant automated tests pass and known limitations are recorded.

- Setup, environment variables, provider configuration and operational
  runbooks are documented.

- No subscription pricing or AI credit pricing has been invented or
  embedded in this specification.

# 17. Final Principle

DigiTechzo Commerce should own the AI orchestration, governance, usage
visibility and merchant experience while remaining provider-flexible. AI
usage must be measurable, attributable, bounded and secure. The platform
must be able to change or add providers without redesigning
merchant-facing features or losing historical usage records.
