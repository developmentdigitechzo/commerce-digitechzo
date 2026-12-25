import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { COMMON } from "@/content/marketing/site";
import type { VisualId } from "@/content/marketing/types";
import { ProductFrame } from "./product-frame";

/**
 * Illustrations of real product screens, drawn with markup only. All values are sample data.
 * The one exception is `chat`, a design preview of a feature in development, and it is captioned as such.
 * Wording inside the mocks is illustrative and hidden from assistive technology (the frame carries the label).
 */

const card = "rounded-lg border border-graphite-200 bg-white";
const pill = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium";
const tone = {
  ok: "bg-success-50 text-success-700",
  info: "bg-info-50 text-info-700",
  warn: "bg-warning-50 text-warning-700",
  idle: "bg-graphite-100 text-graphite-700",
};

function Row({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs text-graphite-700">{children}</div>;
}

function Orders() {
  const rows: [string, string, keyof typeof tone, string][] = [
    ["#1042", "New", "info", "To collect"],
    ["#1041", "Packed", "warn", "To collect"],
    ["#1040", "Delivered", "ok", "Cash collected"],
    ["#1039", "Cancelled", "idle", "Stock released"],
  ];
  return (
    <div className={card}>
      <div className="flex items-center justify-between border-b border-graphite-200 px-3 py-2.5">
        <span className="text-sm font-semibold text-navy-900">Orders</span>
        <span className="text-[11px] text-graphite-500">Cash on delivery</span>
      </div>
      <div className="divide-y divide-graphite-200">
        {rows.map(([id, status, t, pay]) => (
          <Row key={id}>
            <span className="font-mono text-graphite-900">{id}</span>
            <span className={`${pill} ${tone[t]}`}>{status}</span>
            <span className="hidden min-[400px]:inline">{pay}</span>
          </Row>
        ))}
      </div>
    </div>
  );
}

function Connection() {
  const events: [string, string, keyof typeof tone][] = [
    ["order_created", "Accepted", "ok"],
    ["checkout_started", "Accepted", "ok"],
    ["order_created", "Duplicate ignored", "idle"],
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className={`${card} p-3`}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-navy-900">Connection</span>
          <span className={`${pill} ${tone.ok}`}>
            <Icon name="check" size="sm" /> Connected
          </span>
        </div>
        <p className="mt-1.5 text-xs text-graphite-700">First event received. Data as of 10:42.</p>
      </div>
      <div className={card}>
        <div className="border-b border-graphite-200 px-3 py-2.5 text-sm font-semibold text-navy-900">Event log</div>
        <div className="divide-y divide-graphite-200">
          {events.map(([name, status, t], i) => (
            <Row key={i}>
              <span className="truncate font-mono text-graphite-900">{name}</span>
              <span className={`${pill} ${tone[t]}`}>{status}</span>
            </Row>
          ))}
        </div>
      </div>
    </div>
  );
}

function Checklist() {
  const items: [string, string, keyof typeof tone][] = [
    ["Store details", "Done", "ok"],
    ["Products", "Done", "ok"],
    ["Payments: cash on delivery", "On", "ok"],
    ["Shipping and tax review", "Confirmed", "ok"],
    ["Policies", "To do", "warn"],
    ["Online payments", "Planned", "idle"],
  ];
  return (
    <div className={card}>
      <div className="border-b border-graphite-200 px-3 py-2.5 text-sm font-semibold text-navy-900">Setup checklist</div>
      <div className="divide-y divide-graphite-200">
        {items.map(([name, status, t]) => (
          <Row key={name}>
            <span className="text-graphite-900">{name}</span>
            <span className={`${pill} ${tone[t]}`}>{status}</span>
          </Row>
        ))}
      </div>
      <div className="border-t border-graphite-200 p-3">
        <div className="flex min-h-9 items-center justify-center rounded-md bg-graphite-200 text-xs font-medium text-graphite-700">Publish store (1 step left)</div>
      </div>
    </div>
  );
}

function Chat() {
  return (
    <div className="flex flex-col gap-3">
      <div className="ml-8 self-end rounded-2xl rounded-br-sm bg-navy-900 px-3.5 py-2.5 text-sm text-white">Change my logo colour to deep green.</div>
      <div className={`${card} mr-8 self-start rounded-2xl rounded-bl-sm p-3.5`}>
        <p className="text-sm text-graphite-900">Here is the change. Nothing is applied until you confirm.</p>
        <div className="mt-2.5 flex items-center gap-2 text-xs text-graphite-700">
          <span className="h-4 w-4 rounded-full bg-navy-900" /> Current
          <Icon name="next" size="sm" />
          <span className="h-4 w-4 rounded-full bg-accent-700" /> New
        </div>
        <div className="mt-3 flex gap-2">
          <span className="inline-flex min-h-8 items-center rounded-md bg-navy-900 px-3 text-xs font-medium text-white">Confirm</span>
          <span className="inline-flex min-h-8 items-center rounded-md border border-graphite-300 px-3 text-xs font-medium text-graphite-900">Cancel</span>
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-full border border-graphite-300 bg-white px-3.5 py-2">
        <span className="flex-1 text-sm text-graphite-500">Type a message or record a voice note</span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-700 text-white">
          <Icon name="messages" size="sm" />
        </span>
      </div>
    </div>
  );
}

function Stock() {
  const rows: [string, string, string][] = [
    ["Stock received", "+40", "40"],
    ["Order #1040", "-1", "39"],
    ["Order #1041", "-2", "37"],
    ["Order #1039 cancelled", "+1", "38"],
  ];
  return (
    <div className={card}>
      <div className="flex items-center justify-between border-b border-graphite-200 px-3 py-2.5">
        <span className="text-sm font-semibold text-navy-900">Stock ledger</span>
        <span className="text-xs text-graphite-700">
          On hand <span className="font-semibold text-navy-900">38</span>
        </span>
      </div>
      <div className="divide-y divide-graphite-200">
        {rows.map(([what, change, after]) => (
          <Row key={what}>
            <span className="text-graphite-900">{what}</span>
            <span className="flex items-center gap-4 font-mono">
              <span className={change.startsWith("+") ? "text-success-700" : "text-graphite-900"}>{change}</span>
              <span className="w-6 text-right text-graphite-500">{after}</span>
            </span>
          </Row>
        ))}
      </div>
    </div>
  );
}

function Api() {
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-lg bg-navy-950 p-3.5 font-mono text-[11px] leading-relaxed text-graphite-100 sm:text-xs">
        <p>POST /api/v1/events</p>
        <p className="text-graphite-300">Authorization: Bearer ••••••••</p>
        <p className="mt-2">{"{"}</p>
        <p className="pl-3">&quot;event_id&quot;: &quot;order-1001-created&quot;,</p>
        <p className="pl-3">&quot;event_name&quot;: &quot;order_created&quot;,</p>
        <p className="pl-3">&quot;schema_version&quot;: 1</p>
        <p>{"}"}</p>
      </div>
      <div className={`${card} flex items-center justify-between gap-3 p-3`}>
        <span className="font-mono text-xs text-graphite-900">202 accepted</span>
        <span className={`${pill} ${tone.ok}`}>Stored</span>
      </div>
    </div>
  );
}

function Domain() {
  return (
    <div className="flex flex-col gap-3">
      <div className={`${card} p-3`}>
        <div className="flex items-center justify-between gap-3">
          <span className="truncate font-mono text-xs text-graphite-900">shop.example.com</span>
          <span className={`${pill} ${tone.ok}`}>DNS verified</span>
        </div>
        <p className="mt-1.5 text-xs text-graphite-700">Ownership record found.</p>
      </div>
      <div className={card}>
        <div className="border-b border-graphite-200 px-3 py-2.5 text-sm font-semibold text-navy-900">Status</div>
        <div className="divide-y divide-graphite-200">
          <Row>
            <span className="text-graphite-900">Ownership</span>
            <span className={`${pill} ${tone.ok}`}>Verified</span>
          </Row>
          <Row>
            <span className="text-graphite-900">Secure certificate</span>
            <span className={`${pill} ${tone.idle}`}>Not checked yet</span>
          </Row>
          <Row>
            <span className="text-graphite-900">Live</span>
            <span className={`${pill} ${tone.idle}`}>No</span>
          </Row>
        </div>
      </div>
    </div>
  );
}

function Roles() {
  // Mirrors src/server/tenancy/permissions.ts (domain.manage, template.manage, orders.write, usage.read).
  const roles = ["Owner", "Admin", "Manager", "Staff", "Analyst"];
  const rows: [string, boolean[]][] = [
    ["Update orders", [true, true, true, true, false]],
    ["Apply a template", [true, true, true, false, false]],
    ["Manage domains", [true, true, false, false, false]],
    ["View usage", [true, true, true, false, true]],
  ];
  return (
    <div className={card}>
      <div className="border-b border-graphite-200 px-3 py-2.5 text-sm font-semibold text-navy-900">Team roles</div>
      <div className="grid grid-cols-[1fr_repeat(5,2rem)] items-center gap-y-2 px-3 py-3 text-[11px] text-graphite-700 sm:grid-cols-[1fr_repeat(5,2.75rem)]">
        <span />
        {roles.map((r) => (
          <span key={r} className="text-center font-medium text-graphite-900" title={r}>
            {r.slice(0, 2)}
          </span>
        ))}
        {rows.map(([name, cells]) => (
          <div key={name} className="contents">
            <span className="text-xs text-graphite-900">{name}</span>
            {cells.map((on, i) => (
              <span key={i} className="flex justify-center">
                {on ? <Icon name="check" size="sm" className="text-success-700" /> : <span className="h-px w-2.5 bg-graphite-300" />}
              </span>
            ))}
          </div>
        ))}
      </div>
      <p className="border-t border-graphite-200 px-3 py-2 text-[11px] text-graphite-500">Ow Owner · Ad Admin · Ma Manager · St Staff · An Analyst</p>
    </div>
  );
}

function Template() {
  const adds = ["Size option: S, M, L, XL, XXL", "Colour option", "Fabric", "Care instructions", "Fit"];
  return (
    <div className="flex flex-col gap-3">
      <div className={`${card} p-3`}>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-navy-900">Apparel and fashion</span>
          <span className={`${pill} ${tone.info}`}>Preview</span>
        </div>
        <p className="mt-1.5 text-xs text-graphite-700">Would add 5 definitions. Shipping and tax are not changed.</p>
      </div>
      <div className={card}>
        <div className="divide-y divide-graphite-200">
          {adds.map((a) => (
            <Row key={a}>
              <span className="text-graphite-900">{a}</span>
              <span className={`${pill} ${tone.ok}`}>Add</span>
            </Row>
          ))}
        </div>
        <div className="flex gap-2 border-t border-graphite-200 p-3">
          <span className="inline-flex min-h-8 flex-1 items-center justify-center rounded-md bg-navy-900 text-xs font-medium text-white">Apply</span>
          <span className="inline-flex min-h-8 flex-1 items-center justify-center rounded-md border border-graphite-300 text-xs font-medium text-graphite-900">Roll back</span>
        </div>
      </div>
    </div>
  );
}

function Dashboard() {
  const tiles: [string, string][] = [
    ["Orders today", "12"],
    ["Last 7 days", "64"],
    ["To collect", "9"],
  ];
  const bars = [40, 55, 35, 70, 60, 85, 50];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-3">
        {tiles.map(([label, value]) => (
          <div key={label} className={`${card} p-3`}>
            <p className="truncate text-[11px] text-graphite-500">{label}</p>
            <p className="mt-1 text-xl font-semibold text-navy-900">{value}</p>
          </div>
        ))}
      </div>
      <div className={`${card} p-3`}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-navy-900">Orders, last 7 days</span>
          <span className="text-[11px] text-graphite-500">Sample data</span>
        </div>
        <div className="mt-3 flex h-24 items-end gap-2">
          {bars.map((h, i) => (
            <span key={i} className="flex-1 rounded-t bg-accent-600" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <div className={`${card} flex items-center justify-between gap-3 p-3 text-xs`}>
        <span className="text-graphite-900">Low stock: 3 products</span>
        <span className={`${pill} ${tone.warn}`}>Review</span>
      </div>
    </div>
  );
}

const VISUALS: Record<VisualId, { title: string; label: string; render: () => ReactNode; preview?: boolean }> = {
  orders: { title: "Orders", label: "Illustration of the orders list with order numbers, statuses and cash on delivery payment state.", render: Orders },
  connection: { title: "Store connection", label: "Illustration of a connected store showing Connected status and a log of accepted events.", render: Connection },
  checklist: { title: "Store setup", label: "Illustration of the setup checklist with completed steps, one step to do and online payments marked planned.", render: Checklist },
  chat: { title: "Chat Everything", label: "Design preview of the chat assistant asking for confirmation before changing a logo colour.", render: Chat, preview: true },
  stock: { title: "Stock ledger", label: "Illustration of the stock ledger listing each stock movement and the quantity on hand.", render: Stock },
  api: { title: "Event API", label: "Illustration of an event request and its accepted response.", render: Api },
  domain: { title: "Domains", label: "Illustration of a custom domain with verified ownership and a certificate that is not checked yet.", render: Domain },
  roles: { title: "Team", label: "Illustration of a permission table for the owner, admin, manager, staff and analyst roles.", render: Roles },
  template: { title: "Industry template", label: "Illustration of the apparel template preview listing the definitions it would add.", render: Template },
  dashboard: { title: "Dashboard", label: "Illustration of the dashboard with order counts, a seven day chart and a low stock notice.", render: Dashboard },
};

/** Renders one framed product illustration by id. */
export function Visual({ id }: { id: VisualId }) {
  const v = VISUALS[id];
  const Render = v.render;
  return (
    <ProductFrame title={v.title} label={v.label} caption={v.preview ? COMMON.previewNote : COMMON.illustrationNote}>
      <Render />
    </ProductFrame>
  );
}
