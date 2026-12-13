**DIGITECHZO COMMERCE**

**VISIBILITY OF SYSTEM STATUS\
UX & INTERACTION SPECIFICATION**

*Claude Code implementation directive for transparent, responsive and
trustworthy product feedback*

**PRODUCT: DigiTechzo Commerce\
**BRAND: Commerce, Connected.\
VERSION 1.0 \| DECEMBER 2026

# 1. Purpose and Product Principle

This document defines how DigiTechzo Commerce communicates the current
state of the system to users. It applies the UX principle commonly known
as "Visibility of System Status": the product should keep users informed
about what is happening through timely, understandable and useful
feedback.

Users must not have to guess whether an action was received, is
processing, has completed, has failed, is waiting for an external
platform, or needs their attention. Every important operation must
communicate its current state, what has happened, what happens next and
whether the user needs to act.

Use this document together with the DigiTechzo Commerce Master Plan,
Global Brand Positioning Directive and UI Interface & User Navigation
Control Specification. Preserve the brand direction "Commerce,
Connected." and the premium, clear, globally credible SaaS experience.

The existing Zuhi Hijabs source application has not yet been technically
audited in the planning materials. Claude must inspect actual
implementation patterns, architecture and available telemetry before
deciding how to implement status feedback. Do not assume a queue,
real-time transport, monitoring service or integration exists unless
verified.

# 2. Non-Negotiable Status Rules

-   Every meaningful user action receives timely feedback: acknowledged,
    processing, completed, failed or awaiting user/external action.

-   Show the state of the actual operation, not merely the state of the
    button or frontend request.

-   Never show Success when an operation is only queued, accepted,
    partially completed or still awaiting provider confirmation.

-   Use plain language. Explain the consequence and next safe action,
    not just an internal error code.

-   Keep important unresolved problems visible until resolved or
    explicitly dismissed where appropriate.

-   Show timestamps and data freshness wherever users could otherwise
    assume information is live.

-   Status must be scoped to the correct tenant, store, workflow,
    integration and user permissions.

-   Use text labels and icons in addition to colour. Colour alone must
    never communicate status.

-   Do not invent progress percentages, completion estimates, sync
    counts, delivery states or health indicators.

-   Preserve user input and operation context after recoverable errors
    whenever safe.

# 3. Standard Status Model

Define a consistent status vocabulary and map it to actual backend state
transitions. Use only states relevant to each operation; do not force
every entity to use every status.

  -----------------------------------------------------------------------
  Status                  Meaning                 UI treatment / next
                                                  action
  ----------------------- ----------------------- -----------------------
  Not started             The user has not        Explain prerequisites
                          initiated the           and provide the correct
                          operation.              start action.

  Ready                   Required setup is       Show the available
                          complete and the        primary action.
                          operation can begin.    

  Submitting              The user has activated  Disable duplicate
                          the action and the      submission; show
                          request is being sent.  immediate
                                                  acknowledgement.

  Queued                  The system accepted the Say "Queued" or
                          job, but processing has "Waiting to start"; do
                          not started or is       not say completed.
                          waiting for a           
                          worker/provider.        

  In progress             The operation is        Show a progress
                          actively processing.    indicator or current
                                                  step and a safe way to
                                                  leave the page.

  Waiting for external    The system is waiting   Name the service where
  service                 for a platform/provider useful and explain that
                          response.               completion is pending.

  Completed               The operation reached   Show what completed and
                          its defined successful  relevant
                          terminal state.         timestamp/result.

  Partially completed     Some sub-operations     Show completed and
                          succeeded and others    failed parts separately
                          did not.                with retry options.

  Failed                  The operation did not   Explain the reason
                          complete successfully.  where known and offer a
                                                  safe recovery action.

  Needs attention         User action or          Keep a visible warning
                          configuration is        and link to the exact
                          required.               fix.

  Paused                  The operation is        Show who/what paused it
                          intentionally paused.   and how to resume if
                                                  permitted.

  Cancelled               The operation was       Show whether any side
                          stopped before          effects already
                          completion.             occurred.

  Expired                 The operation or        Explain how to renew or
                          authorization is no     restart.
                          longer valid.           

  Disconnected            An external connection  Explain what functions
                          is no longer active.    are affected and
                                                  provide reconnect
                                                  guidance.
  -----------------------------------------------------------------------

# 4. Global Status Visibility

  -----------------------------------------------------------------------
  Location                            Required status information
  ----------------------------------- -----------------------------------
  Top application bar                 Account/workspace notices, active
                                      store context and critical alerts
                                      without overwhelming the user.

  Overview dashboard                  Current store/integration health,
                                      setup tasks, important recent
                                      activity and actionable issues.

  Page header                         Entity status when relevant: Draft,
                                      Active, Paused, Needs attention,
                                      Connected, etc.

  Lists and tables                    Status column or clear status
                                      indicator, updated timestamp where
                                      useful, and accessible filtering.

  Detail pages                        Current state, last updated time,
                                      state history/activity and next
                                      available actions.

  Notifications                       Meaningful events with time,
                                      store/workflow context and a link
                                      to the relevant detail page.

  Persistent banners                  Critical or unresolved account,
                                      security, integration or
                                      operational problems.

  Background task centre              Long-running imports, syncs,
                                      exports, bulk actions and workflow
                                      jobs with state and result.
  -----------------------------------------------------------------------

# 5. Feedback for User Actions

  -----------------------------------------------------------------------
  User action                         Required feedback
  ----------------------------------- -----------------------------------
  Save settings/profile               Immediate saving indicator; then
                                      Saved with timestamp or a clear
                                      failure and preserved input.

  Create/update product               Show submission state; confirm
                                      record creation/update only after
                                      server success; prevent duplicate
                                      creation.

  Publish store                       Show validation, publishing
                                      progress, final published state or
                                      blocking errors. Do not show live
                                      until publication is verified.

  Connect integration                 Show authorization, callback,
                                      validation and sync stages;
                                      distinguish authorized from fully
                                      connected/healthy.

  Disconnect integration              Confirm impact, show disconnecting
                                      state, then disconnected only after
                                      revocation/state update succeeds.

  Enable/pause workflow               Show the request state and confirm
                                      the actual persisted workflow
                                      state. Explain queued jobs if
                                      affected.

  Send/test message                   Distinguish draft, queued,
                                      submitted to provider, accepted,
                                      delivered, failed and unknown where
                                      the provider supports these states.

  Refund/order change                 Show pending approval or processing
                                      state; confirm completion only from
                                      authoritative result. Require
                                      appropriate permission.

  Delete/archive                      Explain what will be affected,
                                      request confirmation, show
                                      processing and verify completion.

  Invite team member                  Distinguish invitation
                                      created/sent, accepted and expired;
                                      do not imply membership until
                                      accepted.
  -----------------------------------------------------------------------

# 6. Loading, Progress and Long-Running Operations

-   Use immediate feedback for interactions so users know the click/tap
    was received.

-   For brief operations, use a compact loading state on the control or
    relevant content area.

-   For long-running tasks, use a persistent progress panel or task
    detail page so the user can navigate elsewhere without losing
    visibility.

-   Use determinate progress only when the backend provides reliable
    progress information, such as completed items out of a known total.

-   Use indeterminate progress when duration/total cannot be calculated.
    Never invent a percentage or countdown.

-   Where possible, show meaningful stages such as Preparing →
    Transferring → Validating → Finalizing rather than an arbitrary
    spinner.

-   Show started time, last update, processed/total counts when real,
    and an estimated duration only when based on reliable data.

-   Handle stalled tasks: show "Taking longer than expected" only when a
    defensible threshold is exceeded; provide refresh/check status or
    support guidance.

-   Support safe cancellation only when the underlying operation can
    genuinely be cancelled. Explain if already-started side effects
    cannot be undone.

-   After completion, show a concise result summary and link to the
    created/imported/exported records.

# 7. Integration and Sync Status

Integration status is critical because DigiTechzo Commerce supports both
native stores and external platforms. A connection can be authorized
while initial sync is still running, or a connection can exist while
individual capabilities are degraded.

  -----------------------------------------------------------------------
  Integration state                   Meaning and message
  ----------------------------------- -----------------------------------
  Not connected                       No active authorization/connection.
                                      CTA: Connect.

  Authorization pending               Merchant must finish platform
                                      approval or installation. CTA:
                                      Continue authorization.

  Validating                          Credentials/permissions are being
                                      checked. Show progress.

  Syncing                             Initial or incremental data
                                      synchronization is in progress.
                                      Show supported progress details.

  Connected                           Connection is active and required
                                      baseline checks passed. Show last
                                      successful sync/event.

  Connected --- attention required    Connection exists, but a
                                      permission, webhook, sync or
                                      capability needs action. Explain
                                      exact issue.

  Degraded                            Some capabilities are failing while
                                      others remain available. List
                                      affected capabilities.

  Reconnecting                        Authorization or service recovery
                                      is in progress.

  Disconnected                        Connection is no longer active.
                                      Explain workflow/data impact and
                                      reconnect action.

  Revocation pending/unknown          External revocation outcome is not
                                      confirmed. Do not claim
                                      disconnected until verified or
                                      clearly label state unknown.
  -----------------------------------------------------------------------

-   Show platform name, connected store, granted capability/scope
    summary, last successful sync, last event received and current
    issue.

-   Separate connection health from data-sync health and feature
    availability.

-   Show sync history with start/end time, records processed, failures
    and retry status when the integration supplies those facts.

-   Distinguish a successful API connection test from a completed data
    sync.

-   Never display a green Connected badge when required authorization is
    expired or essential webhooks are missing.

# 8. Automation and Message Execution Status

Automation must expose the real workflow lifecycle, not a vague Active
label alone.

  -----------------------------------------------------------------------
  Layer                               Statuses / information to show
  ----------------------------------- -----------------------------------
  Workflow configuration              Draft, Validation required, Ready,
                                      Active, Paused, Needs attention,
                                      Archived.

  Workflow run                        Scheduled, Queued, Running,
                                      Waiting, Completed, Partially
                                      completed, Failed, Cancelled,
                                      Skipped.

  Decision result                     Condition matched, Condition not
                                      matched, Suppressed, Stop condition
                                      met, Human approval required.

  Message lifecycle                   Draft, Queued, Submitted, Provider
                                      accepted, Delivered, Read (if
                                      available), Failed, Unknown.

  Execution details                   Trigger event, timestamp, store,
                                      evaluated conditions, action
                                      outcome, retry count, safe error
                                      summary and next step.
  -----------------------------------------------------------------------

-   Clearly distinguish workflow enabled status from an individual
    execution result.

-   Show why a customer was skipped or suppressed, such as no valid
    contact, no consent, opt-out, frequency cap or purchase completed.

-   Before sending, re-check authoritative order status and stop
    conditions as specified in the product plan.

-   Never equate provider accepted with delivered; use provider-specific
    status definitions.

-   Show human approval as a waiting state, not as a failed workflow.

-   Redact personal data and secrets in logs; show only the minimum
    information needed by the user\'s role.

# 9. Data Freshness and Analytics Status

-   Show "Last updated" or "Data as of" timestamps on dashboards and
    reports where data may be delayed.

-   Where data updates asynchronously, explain refresh cadence or sync
    dependency in plain language.

-   Distinguish live/current data from delayed, partial, estimated or
    imported data.

-   Show the selected date range, timezone and active store(s) for
    analytics.

-   Show a visible stale-data or sync-delay warning when a known
    freshness threshold is exceeded.

-   Do not label metrics as real-time unless the underlying event
    pipeline supports that claim.

-   Provide a manual refresh control only when it triggers a real
    refresh; show its progress and result.

# 10. Errors, Recovery and Unknown Outcomes

An error message must help the user decide what to do next. Avoid
generic "Something went wrong" messages as the only explanation.

  -----------------------------------------------------------------------
  Error category                      Expected UX
  ----------------------------------- -----------------------------------
  Validation error                    Identify the field, explain the
                                      requirement and preserve other
                                      valid input.

  Permission error                    Explain that the user lacks access
                                      and identify who can grant it,
                                      without leaking protected
                                      information.

  Network/timeout                     Say the result may be unknown if
                                      the request could have reached the
                                      server; provide a safe status check
                                      before retry.

  Provider/API error                  Name the affected
                                      integration/service where safe,
                                      explain impact and provide
                                      retry/reconnect/support action.

  Partial failure                     List successful and failed items;
                                      offer retry for failed items only
                                      where idempotency is safe.

  Rate limit                          Explain that the service is
                                      temporarily limiting requests; show
                                      retry timing only when supplied by
                                      the provider.

  System/internal error               Give a reference ID and safe next
                                      step; log technical details
                                      internally.

  Unknown outcome                     Do not encourage blind repeat of
                                      payments, messages, refunds or
                                      destructive actions. Check
                                      operation status first.
  -----------------------------------------------------------------------

-   Keep raw stack traces, secrets, internal hostnames and sensitive
    provider payloads out of merchant-facing UI.

-   Provide a support/reference ID for significant failures.

-   Preserve form values and allow safe recovery.

-   Retry must be idempotent or guarded against duplicate side effects.

-   Escalate repeated failures to a persistent Needs attention state and
    internal monitoring.

# 11. Notifications and Attention Management

-   Use transient toasts for brief, non-critical confirmation only.

-   Use persistent in-page status for unresolved integration, security,
    billing or automation problems.

-   Use a notification centre for important events with read/unread
    state, timestamp, store context and destination link.

-   Group repeated events to avoid notification floods while preserving
    an activity history.

-   Allow preferences for non-critical notifications; do not let
    preferences hide critical security or account notices.

-   Notifications must be tenant-scoped and permission-aware.

-   Do not announce every background poll or low-value technical event
    to the user.

# 12. Accessibility and Responsive Behaviour

-   Use accessible live regions for important asynchronous status
    changes; choose polite announcements for routine updates and
    assertive announcements only for urgent, time-sensitive issues.

-   Do not rely on colour or animation alone; include text and
    meaningful icons.

-   Ensure progress indicators have accessible labels and values when
    determinate.

-   Do not move keyboard focus unexpectedly when a background task
    updates.

-   Respect reduced-motion preferences and avoid flashing or rapidly
    changing status indicators.

-   On mobile, keep critical status banners and task progress visible
    without blocking primary actions.

-   Ensure long error text, timestamps and status labels wrap correctly
    on narrow screens.

# 13. Status Data and Engineering Contract

Claude must inspect the existing backend and define status contracts
that reflect persisted operation state. The frontend must not invent
lifecycle transitions based only on local button state.

-   Define explicit state enums or typed status contracts for each
    relevant domain: integration, sync job, workflow, workflow
    execution, message, import/export, publishing and payment-sensitive
    operation where applicable.

-   Define legal state transitions and terminal states. Reject
    impossible transitions server-side.

-   Persist operation IDs, timestamps, actor/source, tenant/store scope
    and safe result/error metadata where appropriate.

-   Use job IDs or operation references for long-running work so the UI
    can poll or subscribe to authoritative status.

-   Use polling, server-sent events, WebSockets or another mechanism
    only after inspecting the stack and infrastructure; choose the
    simplest reliable option.

-   Make status reads permission-checked and tenant-scoped. Never leak
    cross-tenant job details.

-   Use idempotency keys and deduplication for operations that can cause
    duplicate messages, orders, payments or destructive actions.

-   Record status history for important operations and audit sensitive
    state changes.

-   Define stale/in-progress timeouts and reconciliation logic for jobs
    whose worker/provider response is lost.

-   Log detailed diagnostics securely on the server; expose only safe
    summaries to the user.

# 14. Claude Code Implementation Plan

  -----------------------------------------------------------------------
  Phase                   Work                    Exit criteria
  ----------------------- ----------------------- -----------------------
  1 --- Audit             Inspect UI, backend     Status inventory and
                          operation states,       gaps report.
                          jobs/queues,            
                          integrations, logs,     
                          notifications and       
                          current feedback        
                          patterns.               

  2 --- State design      Define state            Reviewed status matrix
                          vocabularies, legal     and contracts.
                          transitions,            
                          user-facing copy and    
                          operation ownership for 
                          each domain.            

  3 --- Shared UI         Build reusable status   Consistent shared
  components              badge, inline status,   components with
                          toast, persistent       accessibility support.
                          banner, progress        
                          indicator, task panel,  
                          activity timeline and   
                          error recovery          
                          components.             

  4 --- Core actions      Apply immediate         No silent or
                          acknowledgement,        false-success actions.
                          saving/submission       
                          states, duplicate       
                          prevention and verified 
                          completion to CRUD and  
                          publishing flows.       

  5 --- Integrations and  Expose authorization,   Integration states
  sync                    sync, health,           reflect real backend
                          capability and          status.
                          reconnect states.       

  6 --- Automation and    Expose workflow and     End-to-end status trace
  messaging               execution lifecycle,    for test workflows.
                          suppression reasons and 
                          message provider        
                          status.                 

  7 --- Analytics and     Add data freshness,     Users can identify
  notifications           notification centre,    stale data and
                          persistent attention    unresolved issues.
                          and task history where  
                          needed.                 

  8 --- QA and hardening  Test slow networks,     Critical operations
                          failures, duplicate     have reliable status
                          clicks, timeouts,       and recovery evidence.
                          partial outcomes,       
                          mobile and              
                          accessibility.          
  -----------------------------------------------------------------------

# 15. Required Test Scenarios

-   Slow network: user clicks Save; immediate acknowledgement appears;
    duplicate submission is prevented.

-   Server validation failure: field-level error appears and valid user
    input remains intact.

-   Timeout with unknown outcome: UI checks operation status before
    offering a repeat action.

-   Long-running import: user navigates away and returns; accurate
    progress and final result remain available.

-   Worker failure: task changes to Failed/Needs attention with a safe
    retry path.

-   Partial sync: successful and failed records are shown separately;
    only failed items can be safely retried.

-   Expired integration credential: connection health changes and
    reconnect guidance appears.

-   Provider accepts but has not delivered a message: UI does not claim
    Delivered.

-   Workflow paused while jobs are queued: UI explains what happens to
    queued executions.

-   Order completed before cart reminder: suppression/stop reason is
    visible and no reminder is sent.

-   Stale analytics: last updated timestamp and stale warning are shown.

-   Tenant isolation: one tenant cannot view another tenant\'s operation
    status, logs or notifications.

-   Mobile and keyboard: progress, errors and important state changes
    remain accessible.

# 16. Acceptance Criteria

-   Every important user action gives timely acknowledgement and a
    truthful final outcome.

-   Queued, processing, waiting, completed, partial, failed and unknown
    states are not confused.

-   Long-running operations remain observable after navigation or
    refresh.

-   Integrations expose connection, sync and capability health
    separately.

-   Automations expose workflow state, execution state, decision
    outcomes and message delivery status.

-   Dashboards explain data freshness and active date/store context.

-   Errors provide a clear next step without exposing sensitive
    technical details.

-   Status components are consistent, accessible, responsive and
    reusable.

-   All status data is permission-checked and scoped to tenant/store.

-   Automated and manual test evidence exists for critical state
    transitions.

# 17. Founder Approval Boundaries

Claude may make routine, reversible UI and engineering decisions that
follow the audited architecture. Ask the founder before adding paid
monitoring/notification services, changing customer-facing promises,
enabling live customer messages, changing payment/refund behaviour,
making production changes or introducing material data-retention
changes.

Explain any required decision in simple language and recommend one
option. Do not ask the non-technical founder to choose routine technical
implementation details.

# 18. Master Prompt --- Paste into Claude Code

> You are the UX status-visibility and application feedback
> implementation lead for DigiTechzo Commerce. Follow this Visibility of
> System Status UX & Interaction Specification together with the
> Commerce Master Plan, Global Brand Positioning Directive and UI
> Interface & User Navigation Control Specification.\
> \
> First inspect the actual repository and identify how operations are
> performed and tracked: frontend requests, backend state, background
> jobs, queues, integrations, webhooks, notifications and logs. Do not
> invent backend progress or assume real-time infrastructure exists.\
> \
> Create a status inventory and explicit state matrix for user actions,
> integrations, sync jobs, workflows, message delivery, publishing,
> imports/exports and analytics freshness. Define legal state
> transitions and ensure the UI reads authoritative persisted state
> rather than guessing from local frontend state.\
> \
> Implement reusable, accessible status components: status labels,
> inline feedback, toasts, persistent banners, progress indicators,
> long-running task panels, activity history and actionable error
> states. Provide immediate acknowledgement for actions, but show
> success only after verified completion. Distinguish queued,
> processing, waiting for an external service, completed, partially
> completed, failed, paused, cancelled and unknown outcomes where
> relevant.\
> \
> Make integrations show authorization, connection health, sync health,
> supported capabilities, last successful sync and last event. Make
> automation show workflow state, each execution\'s result,
> suppression/stop reasons and provider-specific message status. Show
> data freshness on analytics.\
> \
> Protect against duplicate submissions, unsafe retries and unknown
> outcomes for payments, messages and destructive operations. Preserve
> user input after recoverable failures. Never expose stack traces,
> secrets or another tenant\'s status/logs.\
> \
> Use accessible live announcements, text plus icons, responsive layouts
> and reduced-motion support. Test slow networks, timeouts, partial
> failures, stale data, provider delays, duplicate events, tenant
> isolation and mobile/keyboard interaction. Do not claim success unless
> the backend confirms it. Begin with an audit and status matrix, then
> implement incrementally and report test evidence in plain language.

# 19. Final Principle

A trustworthy commerce platform never leaves users guessing. At every
important moment, DigiTechzo Commerce should answer: What is happening?
Has the system received my request? What has completed? What is waiting?
Is anything wrong? What should I do next? Status visibility is not
decoration; it is part of product reliability, user confidence and
operational control.
