import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listStores } from "@/server/modules/stores";
import { ButtonLink, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { getStoreDashboard, getTenantOverview, type StoreDashboard } from "@/server/modules/dashboard";
import type { Store } from "@/server/db/schema";
import { can, type Action, type TenantContext } from "@/server/tenancy/permissions";
import { RangeTabs } from "@/components/dashboard/range-tabs";
import { OverviewScoreboard, OverviewStreet } from "@/components/dashboard/overview-sales";
import { BlockTitle, Shortcuts, TodoTickets, type Shortcut, type TodoItem } from "@/components/living/pieces";
import { Helper } from "@/components/living/helper";
import { Scene } from "@/components/art";
import { parseRange } from "@/lib/dashboard-range";

export const metadata = { title: "Overview" };

export const dynamic = "force-dynamic";

/** Real jobs only: saved order states, stock and payments of the shop in focus, plus stores that are not live yet. */
function todos(stores: Store[], d: StoreDashboard | null): TodoItem[] {
  const list: TodoItem[] = [];
  if (d) {
    const base = `/app/stores/${d.store.id}`;
    const n = (s: "placed" | "confirmed" | "packed") => d.openOrders?.[s] ?? 0;
    const placed = "All open orders, whatever the date";
    if (n("placed") > 0) list.push({ key: "confirm", hue: "coral", icon: "orders", count: n("placed"), title: n("placed") === 1 ? "new order to confirm" : "new orders to confirm", hint: placed, href: `${base}/orders?status=placed`, cta: "Confirm now" });
    if (n("confirmed") > 0) list.push({ key: "pack", hue: "marigold", icon: "products", count: n("confirmed"), title: "ready to pack", hint: placed, href: `${base}/orders?status=confirmed`, cta: "Start packing" });
    if (n("packed") > 0) list.push({ key: "ship", hue: "sky", icon: "shipping", count: n("packed"), title: "packed, waiting to ship", hint: placed, href: `${base}/orders?status=packed`, cta: "Send them out" });
    const out = d.stock?.out ?? 0;
    const low = d.stock?.low ?? 0;
    if (out > 0) list.push({ key: "out", hue: "pink", icon: "inventory", count: out, title: "out of stock", hint: "Shoppers cannot buy these", href: `${base}/dashboard#stock`, cta: "See which" });
    if (low > 0) list.push({ key: "low", hue: "marigold", icon: "inventory", count: low, title: "running low", hint: "Refill before they sell out", href: `${base}/dashboard#stock`, cta: "See which" });
    const cod = d.openPayments?.payOnDelivery ?? 0;
    if (cod > 0) list.push({ key: "collect", hue: "green", icon: "billing", count: cod, title: cod === 1 ? "payment to collect" : "payments to collect", hint: "Pay on delivery, not collected yet", href: `${base}/dashboard#payments`, cta: "Open payments" });
    const unpaid = d.openPayments?.awaitingPayment ?? 0;
    if (unpaid > 0) list.push({ key: "unpaid", hue: "coral", icon: "billing", count: unpaid, title: unpaid === 1 ? "order not paid yet" : "orders not paid yet", hint: "Waiting for the customer's online payment", href: `${base}/dashboard#payments`, cta: "Open payments" });
  }
  for (const s of stores) {
    if (s.status === "draft") list.push({ key: s.id, hue: "violet", icon: "stores", title: s.name, hint: "Finish setup to publish", href: `/app/stores/${s.id}`, cta: "Continue setup" });
    if (s.status === "pending_connection") list.push({ key: s.id, hue: "sky", icon: "integrations", title: s.name, hint: "Waiting for first event", href: `/app/stores/${s.id}`, cta: "Check connection" });
  }
  return list;
}

function shortcuts(ctx: TenantContext, store: Store): Shortcut[] {
  const b = `/app/stores/${store.id}`;
  const all: (Shortcut & { needs: Action })[] = [
    { href: `${b}/counter`, label: "Counter bill", hue: "coral", scene: "money", needs: "counter.bill" },
    { href: `${b}/products/new`, label: "Add product", hue: "marigold", scene: "products", needs: "catalogue.write" },
    { href: `${b}/orders`, label: "Orders", hue: "coral", scene: "orders", needs: "orders.read" },
    { href: `${b}/design`, label: "Shop design", hue: "pink", scene: "shop", needs: "storefront.design" },
    { href: `${b}/shipping`, label: "Delivery", hue: "sky", scene: "delivery", needs: "commerce.manage" },
    { href: `${b}/customers`, label: "Customers", hue: "violet", scene: "customers", needs: "customers.read" },
    { href: `${b}/stock-audit`, label: "Stock count", hue: "marigold", scene: "count", needs: "counter.bill" },
    { href: `${b}/reports`, label: "Reports", hue: "green", scene: "money", needs: "reports.read" },
  ];
  return all.filter((x) => can(ctx.role, x.needs));
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const range = parseRange((await searchParams).range);
  const { session, ctx } = await requireContext();
  const db = await getDb();
  const stores = await listStores(db, ctx);
  if (stores.length === 0) redirect("/app/onboarding");

  // The shop in focus: the one picked in the switcher, else the first live DigiTechzo store.
  const native = stores.filter((s) => s.mode === "native");
  const focus = native.find((s) => s.id === session.activeStoreId) ?? native.find((s) => s.status === "active") ?? native[0] ?? null;
  const [overview, dash] = await Promise.all([getTenantOverview(db, ctx, { range }), focus ? getStoreDashboard(db, ctx, focus.id, { range }) : null]);
  const jobs = todos(stores, dash);
  const tiles = focus ? shortcuts(ctx, focus) : [];
  const firstName = session.user.name.trim().split(/\s+/)[0];

  return (
    <>
      <PageHeader
        title="Overview"
        description={firstName ? `Hi ${firstName}, your shops at a glance.` : "Your shops at a glance."}
        actions={
          <>
            <RangeTabs basePath="/app" current={range} />
            <ButtonLink href="/app/onboarding">
              <Icon name="add" size="sm" />
              Add store
            </ButtonLink>
          </>
        }
      />

      <OverviewScoreboard o={overview} />

      <section className="mb-8">
        <BlockTitle title="What needs you" hint={focus && stores.length > 1 ? `Orders, stock and payments are from ${focus.name}` : undefined} />
        {jobs.length > 0 ? (
          <TodoTickets items={jobs} />
        ) : (
          <div className="hue-green flex items-center gap-4 rounded-[var(--radius-card)] bg-hue-soft px-5 py-3">
            <Scene name="shop" className="w-28 shrink-0" />
            <div>
              <p className="font-bold text-navy-900">All clear</p>
              <p className="text-sm text-graphite-700">{focus ? `${stores.length > 1 ? `${focus.name}: no` : "No"} open orders, no low stock and nothing left to collect.` : "Every store is live or connected."}</p>
            </div>
          </div>
        )}
      </section>

      {focus && tiles.length > 0 && (
        <section className="mb-8">
          <BlockTitle title="Jump to" hint={stores.length > 1 ? focus.name : undefined} />
          <Shortcuts items={tiles} label="Shortcuts" />
        </section>
      )}

      <section className="mb-8">
        <BlockTitle
          title="Your street"
          hint={`${stores.length} ${stores.length === 1 ? "shop" : "shops"}, ${stores.filter((s) => s.status === "active").length} active`}
        />
        <OverviewStreet o={overview} />
      </section>

      {can(ctx.role, "assistant.use") && (
        <Link
          href="/app/assistant"
          className="group flex items-center gap-4 overflow-hidden rounded-[var(--radius-card)] bg-accent-100 px-5 py-4 transition-transform duration-300 ease-spring hover:-translate-y-1 active:scale-[0.98]"
        >
          <Helper className="w-20 transition-transform duration-300 ease-spring group-hover:scale-110" />
          <span className="min-w-0">
            <span className="block text-lg font-bold tracking-[-0.02em] text-navy-900">Rather just say it?</span>
            <span className="mt-0.5 block text-sm text-graphite-700">Ask for orders, add a product or change a price by chat or voice.</span>
            <span className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-accent-700">
              Talk to the assistant <Icon name="next" size="sm" className="transition-transform duration-200 group-hover:translate-x-1" />
            </span>
          </span>
        </Link>
      )}
    </>
  );
}
