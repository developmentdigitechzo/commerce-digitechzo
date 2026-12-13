import { requireContext } from "@/server/auth/session";
import { EVENT_NAMES, MAX_EVENT_BYTES } from "@/server/modules/events";
import { Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Developer Center" };

const example = `POST /api/v1/events
Authorization: Bearer dtz_sk_…        (server key — keep it on your server)
Content-Type: application/json

{
  "event_id": "order-1001-created",   // unique per event; retries reuse it
  "event_name": "order_created",
  "schema_version": 1,
  "occurred_at": "2026-12-13T10:00:00Z",
  "subject": { "order_id": "1001", "customer_id": "c-42" },
  "data": { "total": 1799, "currency": "INR" }
}`;

const responses: [string, string][] = [
  ["202 accepted", "Stored. The first accepted event marks the connection Connected."],
  ["200 duplicate", "Same event_id already received for this store. Safe to treat as success."],
  ["400 invalid_event / invalid_json", "Fix the payload; `issues` lists each field problem. Do not retry unchanged."],
  ["401 invalid_api_key", "Key missing, malformed, rotated or revoked."],
  ["403 integration_disconnected", "Reconnect the store in DigiTechzo Commerce."],
  ["413 payload_too_large", `Body exceeds ${MAX_EVENT_BYTES / 1024} KB.`],
  ["415 unsupported_media_type", "Send Content-Type: application/json."],
  ["429 rate_limited", "Retry with exponential backoff."],
];

export default async function DevelopersPage() {
  await requireContext();
  return (
    <>
      <PageHeader
        title="Developer Center"
        description="Connect a custom website by sending commerce events from your server. The store and workspace are determined by your API key — never by the request body."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-navy-900">Send an event</h2>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-navy-950 p-4 font-mono text-xs leading-relaxed text-graphite-100">
            {example}
          </pre>
          <h3 className="mt-6 text-sm font-semibold text-navy-900">Responses</h3>
          <dl className="mt-2 divide-y divide-graphite-200 text-sm">
            {responses.map(([code, text]) => (
              <div key={code} className="grid gap-1 py-2 sm:grid-cols-[14rem_1fr]">
                <dt className="font-mono text-xs text-graphite-900">{code}</dt>
                <dd className="text-graphite-700">{text}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-6 text-sm font-semibold text-navy-900">Rules</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-graphite-700">
            <li>Every response includes a <code className="font-mono text-xs">trace_id</code> — quote it when contacting support.</li>
            <li><code className="font-mono text-xs">occurred_at</code> must be within the last 30 days and not more than 5 minutes in the future.</li>
            <li>Order and payment events must come from your server, not from browser code.</li>
            <li>Send only the personal data you need. Never send card numbers or passwords.</li>
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-navy-900">Supported event names</h2>
          <p className="mt-1 text-xs text-graphite-500">Schema version 1</p>
          <ul className="mt-3 flex flex-col gap-1">
            {EVENT_NAMES.map((n) => (
              <li key={n} className="font-mono text-xs text-graphite-900">
                {n}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
