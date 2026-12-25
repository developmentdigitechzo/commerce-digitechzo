import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const developers: MarketingPageContent = {
  meta: {
    path: "/developers",
    title: "Developers",
    description:
      "Send commerce events from any website with one authenticated request. API keys are shown once and stored as hashes. Outbound webhooks and read APIs are planned.",
  },
  hero: {
    eyebrow: "Developers",
    title: "A small, strict API for commerce events.",
    lead: "Connect a custom website by sending events from your server. Requests are validated, duplicates are ignored, and every response carries a trace id.",
    visual: "api",
    note: "The event API is available. Outbound webhooks are planned.",
  },
  blocks: [
    {
      kind: "code",
      eyebrow: "Event API",
      title: "Send an event",
      body: "Authenticate with a server key. The key decides the store and workspace, so the request body never names them. Reuse the same event id when you retry.",
      codeLabel: "Example request",
      code: `POST /api/v1/events
Authorization: Bearer <your server key>
Content-Type: application/json

{
  "event_id": "order-1001-created",
  "event_name": "order_created",
  "schema_version": 1,
  "occurred_at": "2026-12-13T10:00:00Z",
  "subject": { "order_id": "1001", "customer_id": "c-42" },
  "data": { "total": 1799, "currency": "INR" }
}`,
      link: { href: "/app/developers", label: "Open the Developer Center (sign-in required)" },
    },
    {
      kind: "comparison",
      eyebrow: "Responses",
      title: "Clear answers to every request",
      tone: "muted",
      caption: "Event API response codes",
      columns: ["Response", "Meaning", "What to do"],
      rows: [
        { label: "202 accepted", cells: ["The event is stored.", "Nothing. The first accepted event marks the connection Connected."] },
        { label: "200 duplicate", cells: ["This event id was already received.", "Treat it as success."] },
        { label: "400 invalid", cells: ["The payload failed validation.", "Fix the listed fields. Do not retry unchanged."] },
        { label: "401 invalid key", cells: ["The key is missing, rotated or revoked.", "Use the current key."] },
        { label: "403 disconnected", cells: ["The store was disconnected.", "Reconnect it in the app."] },
        { label: "413 too large", cells: ["The body is over the size limit.", "Send a smaller payload."] },
        { label: "429 rate limited", cells: ["Too many requests.", "Retry with exponential backoff."] },
      ],
    },
    {
      kind: "capabilities",
      eyebrow: "What exists",
      title: "Developer surface, stated honestly",
      showLegend: true,
      groups: [
        {
          title: "Event intake",
          icon: "developers",
          rows: [
            { name: "Event API", detail: "Twelve event kinds, schema version 1, strict validation and size limits.", status: CAP.eventApi },
            { name: "Idempotency", detail: "A repeated event id for the same store is acknowledged and not stored twice.", status: CAP.eventApi },
            { name: "Rate limiting", detail: "Requests are throttled per key.", status: CAP.eventApi },
            { name: "Event log", detail: "The most recent events for a store, visible in the app.", status: CAP.eventLog },
          ],
        },
        {
          title: "Keys",
          icon: "team",
          rows: [
            { name: "Server keys", detail: "Shown once at creation. Only a hash is stored.", status: CAP.apiKeys },
            { name: "Rotate and revoke", detail: "Rotate a key, disconnect a store and reconnect it.", status: CAP.apiKeys },
          ],
        },
        {
          title: "Connectors and what is next",
          icon: "integrations",
          rows: [
            { name: "WooCommerce connector", detail: "Read-only REST keys, an import and signed webhooks. No plugin. Tested with a simulated store so far.", status: CAP.wooCommerce },
            { name: "Outbound webhooks", detail: "Signed notifications from the platform to your endpoint.", status: CAP.outboundWebhooks },
            { name: "Shopify connector", detail: "A connection for Shopify stores.", status: CAP.shopify },
            { name: "Read APIs and SDKs", detail: "Reading data back out, and client libraries.", status: "planned" },
          ],
        },
      ],
    },
    {
      kind: "featureGrid",
      eyebrow: "Rules",
      title: "Four rules that keep integrations safe",
      tone: "muted",
      columns: 2,
      items: [
        { icon: "team", title: "Keep the key on your server", body: "Send order and payment events from server code, never from the browser." },
        { icon: "copy", title: "One id per event", body: "Retries must reuse the same event id so the event is never counted twice." },
        { icon: "info", title: "Send only what is needed", body: "Never send card numbers or passwords. Send the least personal data that does the job." },
        { icon: "search", title: "Quote the trace id", body: "Every response includes a trace id that identifies the request." },
      ],
    },
    {
      kind: "faq",
      title: "Questions from developers",
      items: [
        { q: "Is there a sandbox?", a: "There is no separate sandbox yet. You can create a connected store in your workspace and send test events to it." },
        { q: "Are webhooks available?", a: "The platform accepts signed webhooks from WooCommerce. Outbound webhooks, from the platform to your systems, are planned." },
        { q: "Where is the full reference?", a: "The Developer Center inside the app shows the sample request, all event names, response codes and rules. It needs a sign-in." },
      ],
    },
  ],
};
