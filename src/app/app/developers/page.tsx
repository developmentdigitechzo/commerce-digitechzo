import { requireContext } from "@/server/auth/session";
import { EVENT_NAMES, MAX_EVENT_BYTES } from "@/server/modules/events";
import { Disclosure, PageHeader } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { Icon, type IconName } from "@/components/icons";
import { BlockTitle } from "@/components/living/pieces";
import life from "@/components/living/living.module.css";
import { hueClass, type Hue } from "@/lib/page-look";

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

type Outcome = "ok" | "fix" | "wait";
const outcomes: Record<Outcome, { hue: Hue; icon: IconName; word: string }> = {
  ok: { hue: "green", icon: "check", word: "It worked" },
  fix: { hue: "coral", icon: "error", word: "Fix it, then send again" },
  wait: { hue: "marigold", icon: "retry", word: "Wait, then retry" },
};
const responses: [string, string, Outcome][] = [
  ["202 accepted", "Stored. The first accepted event marks the connection Connected.", "ok"],
  ["200 duplicate", "Same event_id already received for this store. Safe to treat as success.", "ok"],
  ["400 invalid_event / invalid_json", "Fix the payload; `issues` lists each field problem. Do not retry unchanged.", "fix"],
  ["401 invalid_api_key", "Key missing, malformed, rotated or revoked.", "fix"],
  ["403 integration_disconnected", "Reconnect the store in DigiTechzo Commerce.", "fix"],
  ["413 payload_too_large", `Body exceeds ${MAX_EVENT_BYTES / 1024} KB.`, "fix"],
  ["415 unsupported_media_type", "Send Content-Type: application/json.", "fix"],
  ["429 rate_limited", "Retry with exponential backoff.", "wait"],
];

const areaHue: [RegExp, Hue][] = [
  [/order|refund|return/, "coral"],
  [/cart|checkout/, "marigold"],
  [/payment/, "green"],
  [/customer|lead|consent/, "violet"],
  [/product|stock|inventory/, "sky"],
];
const hueForEvent = (n: string): Hue => areaHue.find(([re]) => re.test(n))?.[1] ?? "teal";

/** How an event travels: your server, with your key, to this workspace. */
function Trip() {
  const stops: { icon: IconName; label: string; hue: Hue }[] = [
    { icon: "developers", label: "Your server", hue: "sky" },
    { icon: "lock", label: "Your server key", hue: "marigold" },
    { icon: "stores", label: "Your store here", hue: "pink" },
  ];
  return (
    <section className="mb-8 rounded-[var(--radius-card)] border border-graphite-200 bg-white px-3 py-5 shadow-e1 sm:px-8">
      <ol className="flex">
        {stops.map((x, i) => (
          <li key={x.label} className={`${hueClass[x.hue]} relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center`}>
            {i < stops.length - 1 && (
              <span aria-hidden="true" className="absolute left-1/2 top-[1.875rem] h-1 w-full">
                <span className={`${life.belt} absolute inset-0 text-graphite-300`} />
              </span>
            )}
            <span aria-hidden="true" style={{ animationDelay: `${i * 120}ms` }} className="relative flex h-16 w-16 animate-pop items-center justify-center rounded-[1.25rem] border-4 border-white bg-hue-soft text-hue-ink">
              <Icon name={x.icon} size="lg" />
            </span>
            <span className="text-[0.8125rem] font-bold leading-4 text-navy-900 sm:text-[0.9375rem]">{x.label}</span>
          </li>
        ))}
      </ol>
      <p className="mx-auto mt-4 max-w-md text-center text-sm leading-6 text-graphite-700">Your API key decides the store and workspace. The request body never does.</p>
    </section>
  );
}

export default async function DevelopersPage() {
  await requireContext();
  return (
    <>
      <PageHeader title="Developer Center" breadcrumb={[{ label: "Connections" }, { label: "Developer Center" }]} />
      <Trip />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-8">
          <section className="on-dark overflow-hidden rounded-[var(--radius-card)] bg-navy-950 text-white">
            <div className="flex items-center gap-3 border-b border-white/15 px-4 py-2.5">
              <span aria-hidden="true" className="flex gap-1.5">
                <span className="h-3 w-3 rounded-full bg-[#ff6a4d]" />
                <span className="h-3 w-3 rounded-full bg-[#ffb52e]" />
                <span className="h-3 w-3 rounded-full bg-[#1fb573]" />
              </span>
              <h2 className="flex-1 text-[0.9375rem] font-semibold">Send an event</h2>
              <CopyButton text={example} label="Copy" />
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-graphite-100" tabIndex={0}>{example}</pre>
          </section>

          <section>
            <BlockTitle title="Responses" hint="What our reply means for your code" />
            <ul className="stagger grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {responses.map(([code, text, kind]) => {
                const o = outcomes[kind];
                const [num, ...rest] = code.split(" ");
                return (
                  <li key={code} className={`${hueClass[o.hue]} flex min-w-0 gap-3 rounded-2xl bg-hue-soft p-3.5`}>
                    <span className="tabular text-2xl font-bold leading-7 tracking-[-0.04em] text-hue-ink">{num}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-mono text-xs font-semibold leading-5 text-navy-900">{rest.join(" ")}</span>
                      <span className="mt-0.5 block text-[0.8125rem] leading-5 text-graphite-700">{text}</span>
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-hue-ink"><Icon name={o.icon} size="sm" /> {o.word}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <Disclosure summary="Rules">
            <ul className="list-disc space-y-1 pl-5">
              <li>Every response includes a <code className="font-mono text-xs">trace_id</code>. Quote it to support.</li>
              <li><code className="font-mono text-xs">occurred_at</code> must be within the last 30 days and at most 5 minutes ahead.</li>
              <li>Send order and payment events from your server, not browser code.</li>
              <li>Send only the personal data you need. Never send card numbers or passwords.</li>
            </ul>
          </Disclosure>
        </div>

        <section>
          <BlockTitle title="Event names" end={<span className="text-xs text-graphite-600">Schema v1</span>} />
          <ul className="stagger flex flex-wrap gap-1.5">
            {EVENT_NAMES.map((n) => (
              <li key={n} className={`${hueClass[hueForEvent(n)]} rounded-full bg-hue-soft px-3 py-1.5 font-mono text-xs font-medium text-hue-ink`}>
                {n}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
