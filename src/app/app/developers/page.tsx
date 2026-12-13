import { requireContext } from "@/server/auth/session";
import { EVENT_NAMES, MAX_EVENT_BYTES } from "@/server/modules/events";
import { Card, Disclosure, PageHeader, SectionTitle, TableWrap, tableClass, tdClass, thClass, theadClass } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { Icon } from "@/components/icons";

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
      <PageHeader title="Developer Center" breadcrumb={[{ label: "Connections" }, { label: "Developer Center" }]} />
      <p className="-mt-2 mb-5 flex items-center gap-2 text-sm text-graphite-700">
        <Icon name="info" size="sm" className="text-graphite-500" />
        Your API key decides the store and workspace. The request body never does.
      </p>
      <div className="grid gap-5 lg:grid-cols-[1fr_16rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <div className="flex items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
              <SectionTitle icon="developers">Send an event</SectionTitle>
              <CopyButton text={example} label="Copy" />
            </div>
            <pre className="m-4 overflow-x-auto rounded-md bg-navy-950 p-4 font-mono text-xs leading-relaxed text-graphite-100">{example}</pre>
          </Card>

          <Card>
            <div className="border-b border-graphite-200 px-4 py-3">
              <SectionTitle icon="messages">Responses</SectionTitle>
            </div>
            <TableWrap>
              <table className={tableClass}>
                <thead className={theadClass}>
                  <tr>
                    <th scope="col" className={thClass}>Status</th>
                    <th scope="col" className={thClass}>Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-graphite-200">
                  {responses.map(([code, text]) => (
                    <tr key={code}>
                      <td className={`${tdClass} whitespace-nowrap align-top font-mono text-xs text-graphite-900`}>{code}</td>
                      <td className={`${tdClass} text-graphite-700`}>{text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </Card>

          <Disclosure summary="Rules">
            <ul className="list-disc space-y-1 pl-5">
              <li>Every response includes a <code className="font-mono text-xs">trace_id</code>. Quote it to support.</li>
              <li><code className="font-mono text-xs">occurred_at</code> must be within the last 30 days and at most 5 minutes ahead.</li>
              <li>Send order and payment events from your server, not browser code.</li>
              <li>Send only the personal data you need. Never send card numbers or passwords.</li>
            </ul>
          </Disclosure>
        </div>

        <Card>
          <div className="flex items-center justify-between gap-2 border-b border-graphite-200 px-4 py-3">
            <SectionTitle icon="orders">Event names</SectionTitle>
            <span className="text-xs text-graphite-500">Schema v1</span>
          </div>
          <ul className="flex flex-wrap gap-1.5 p-4">
            {EVENT_NAMES.map((n) => (
              <li key={n} className="rounded-md bg-graphite-100 px-2 py-1 font-mono text-xs text-graphite-900">
                {n}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
