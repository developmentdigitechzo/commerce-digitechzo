import { CAP } from "./status";
import type { MarketingPageContent } from "./types";

export const connectStore: MarketingPageContent = {
  meta: {
    path: "/connect-store",
    title: "Connect Existing Store",
    description:
      "Keep the website you already run and connect it without migration. Custom websites connect today through the event API. WooCommerce is in development and Shopify is planned.",
  },
  hero: {
    eyebrow: "Connect Existing Store",
    title: "Keep your store. Connect it.",
    lead: "No migration and no rebuild. Your current website stays the source of truth for checkout and orders, and sends events to DigiTechzo Commerce with one key.",
    visual: "connection",
    note: "Custom websites can connect today. WooCommerce is in development. Shopify is planned.",
  },
  blocks: [
    {
      kind: "comparison",
      eyebrow: "Supported platforms",
      title: "What can connect, stated plainly",
      intro: "We do not list a connector as available until it is built and tested.",
      caption: "Connection options and their status",
      columns: ["Platform", "Status", "How it connects"],
      rows: [
        { label: "Custom website", cells: [{ status: CAP.eventApi }, "Your developer sends events from your server with an API key."] },
        { label: "WooCommerce", cells: [{ status: CAP.wooCommerce }, "A connector is being built. It cannot be used yet."] },
        { label: "Shopify", cells: [{ status: CAP.shopify }, "Not started."] },
      ],
    },
    {
      kind: "steps",
      eyebrow: "How it works",
      title: "Connected in four steps",
      tone: "muted",
      items: [
        { title: "Choose Connect Existing Store", body: "Sign up and add your website as a connected store.", status: CAP.twoPaths },
        { title: "Copy your key", body: "A server key is shown once. Only a hash is stored, so keep the key somewhere safe.", status: CAP.apiKeys },
        { title: "Send your first event", body: "Your website posts an event such as an order being created.", status: CAP.eventApi },
        { title: "See it turn Connected", body: "The store shows Connected only after the first real event is accepted.", status: CAP.connectionStatus },
      ],
    },
    {
      kind: "split",
      eyebrow: "Truthful status",
      title: "Connected means an event really arrived.",
      body: "The connection page refreshes itself and shows the time the data was read. Duplicates are ignored, and bad or oversized requests are refused with a clear reason.",
      bullets: [
        { text: "Connection health with a Data as of time", status: CAP.connectionStatus },
        { text: "Event log of recent events", status: CAP.eventLog },
        { text: "Rotate the key, disconnect and reconnect", status: CAP.apiKeys },
      ],
      visual: "connection",
    },
    {
      kind: "code",
      eyebrow: "For your developer",
      title: "One request to send an event",
      body: "The API key decides the store and workspace. The request body never does. Retries reuse the same event id, so an event is never counted twice.",
      tone: "muted",
      codeLabel: "Example request",
      code: `POST /api/v1/events
Authorization: Bearer <your server key>
Content-Type: application/json

{
  "event_id": "order-1001-created",
  "event_name": "order_created",
  "schema_version": 1,
  "occurred_at": "2026-12-13T10:00:00Z",
  "subject": { "order_id": "1001" },
  "data": { "total": 1799, "currency": "INR" }
}`,
      link: { href: "/developers", label: "Developer overview" },
    },
    {
      kind: "featureGrid",
      eyebrow: "What happens next",
      title: "What connected stores get today, and what is coming",
      columns: 3,
      items: [
        { icon: "integrations", title: "Event intake", body: "Twelve kinds of commerce events are accepted, validated and stored.", status: CAP.eventApi },
        { icon: "overview", title: "Website activity on the dashboard", body: "Connected stores show event activity on their dashboard.", status: CAP.dashboard },
        { icon: "analytics", title: "Orders and customers from events", body: "Events are stored today. Turning them into orders, customers and analytics is planned.", status: CAP.eventProcessing },
        { icon: "automations", title: "Automation", body: "The rules engine exists as an early version with a test outbox. It does not send live messages.", status: CAP.automationEngine },
        { icon: "messages", title: "Live email and messaging", body: "Customer messages need a messaging provider, which is not connected.", status: CAP.liveMessaging },
        { icon: "developers", title: "Outbound webhooks", body: "Notifications from the platform to your systems.", status: CAP.outboundWebhooks },
      ],
    },
    {
      kind: "faq",
      title: "Questions about connecting",
      tone: "muted",
      items: [
        { q: "Do I have to move my products or orders?", a: "No. Your existing website stays in charge of checkout and orders. Nothing is migrated." },
        { q: "Can I connect WooCommerce today?", a: "Not yet. A WooCommerce connector is in development. Custom websites can connect today through the event API." },
        { q: "What if my key is exposed?", a: "Rotate it. The old key stops working and a new one is shown once." },
        { q: "Is every feature available for connected stores?", a: "No. Connected stores get event intake, status and activity today. Features that depend on processing those events are planned." },
      ],
    },
  ],
};
