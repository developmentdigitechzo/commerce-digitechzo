import Link from "@/components/link";
import { notFound } from "next/navigation";
import { listCategories, listProducts } from "@/server/modules/catalogue";
import { discountUsage } from "@/server/modules/discounts";
import { isDomainError } from "@/server/modules/errors";
import { can } from "@/server/tenancy/permissions";
import { Alert, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { utcToZonedLocal } from "@/lib/zoned-time";
import { OnPill, Panel } from "@/components/commerce/pieces";
import { loadCommercePage } from "../../commerce-shared";
import { DiscountForm } from "../discount-form";

export const metadata = { title: "Discount code" };

export default async function DiscountDetailPage({ params, searchParams }: { params: Promise<{ storeId: string; discountId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { storeId, discountId } = await params;
  const saved = (await searchParams).saved === "1";
  const page = await loadCommercePage(storeId, "Discount code", "discounts.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, currency, timezone } = page;
  const usage = await discountUsage(db, ctx, store.id, discountId).catch((e) => {
    if (isDomainError(e) && (e.code === "not_found" || e.code === "validation")) notFound();
    throw e;
  });
  const d = usage.discount;
  const canManage = can(ctx.role, "discounts.manage");
  const [products, categories] = canManage
    ? await Promise.all([
        listProducts(db, ctx, store.id, { limit: 200 }).then((r) => r.rows.map((p) => ({ id: p.id, name: p.name }))),
        listCategories(db, ctx, store.id).then((r) => r.map((c) => ({ id: c.id, name: c.name }))),
      ])
    : [[], []];
  const crumbs = [
    { label: "Stores", href: "/app/stores" },
    { label: store.name, href: `/app/stores/${store.id}` },
    { label: "Discount codes", href: `/app/stores/${store.id}/discounts` },
    { label: d.code },
  ];
  return (
    <>
      <PageHeader breadcrumb={crumbs} title={`Code ${d.code}`} meta={<OnPill on={d.enabled}>{d.enabled ? "Switched on" : "Switched off"}</OnPill>} />
      {saved && <div className="mb-4"><Alert tone="success">Discount created.</Alert></div>}
      <div className="hue-pink grid gap-5 lg:grid-cols-[1fr_22rem] lg:items-start">
        <Panel title="Details" icon="discounts">
          <div>
            {canManage ? (
              <DiscountForm
                storeId={store.id}
                currency={currency}
                timezone={timezone}
                products={products}
                categories={categories}
                initial={{
                  discountId: d.id,
                  code: d.code,
                  type: d.type as "percentage" | "fixed",
                  value: d.type === "percentage" ? String(d.value / 100) : minorToMajorString(d.value, currency),
                  minOrder: d.minOrderMinor > 0 ? minorToMajorString(d.minOrderMinor, currency) : "",
                  startsAt: d.startsAt ? utcToZonedLocal(d.startsAt, timezone) : "",
                  endsAt: d.endsAt ? utcToZonedLocal(d.endsAt, timezone) : "",
                  usageLimit: d.usageLimit === null ? "" : String(d.usageLimit),
                  perCustomerLimit: d.perCustomerLimit === null ? "" : String(d.perCustomerLimit),
                  appliesTo: d.appliesTo as "all" | "products" | "categories",
                  productIds: d.productIds,
                  categoryIds: d.categoryIds,
                  enabled: d.enabled,
                }}
              />
            ) : (
              <p className="text-sm text-graphite-700">Your role can view this code but not change it.</p>
            )}
          </div>
        </Panel>
        <Panel title="Usage" icon="analytics" className="max-lg:order-first">
          <dl className="grid grid-cols-2 gap-2.5" data-testid="discount-usage">
            <div className="col-span-2 rounded-2xl bg-hue-soft p-4">
              <dt className="text-sm font-medium text-hue-ink">Discount given</dt>
              <dd className="mt-1 animate-pop text-3xl font-extrabold tracking-[-0.03em] text-navy-900 tabular"><span data-testid="usage-given">{formatMinor(usage.discountGivenMinor, currency)}</span></dd>
            </div>
            <div className="rounded-2xl bg-graphite-50 p-4">
              <dt className="text-xs font-medium text-graphite-700">Orders using it now</dt>
              <dd className="mt-1 text-2xl font-extrabold text-navy-900 tabular"><span data-testid="usage-active">{usage.activeUses}</span>{d.usageLimit !== null ? <span className="text-base font-semibold text-graphite-600"> of {d.usageLimit}</span> : ""}</dd>
            </div>
            <div className="rounded-2xl bg-graphite-50 p-4">
              <dt className="text-xs font-medium text-graphite-700">Given back (cancelled or expired orders)</dt>
              <dd className="mt-1 text-2xl font-extrabold text-navy-900 tabular">{usage.releasedUses}</dd>
            </div>
          </dl>
          {usage.recent.length > 0 ? (
            <ul className="mt-3 flex flex-col gap-1 text-sm">
              {usage.recent.map((r) => (
                <li key={r.orderId}>
                  <Link href={`/app/stores/${store.id}/orders/${r.orderId}`} className="flex min-h-14 items-center justify-between gap-3 rounded-2xl px-3 py-2 transition-colors duration-150 hover:bg-hue-soft">
                    <span>
                      <span className="font-semibold text-hue-ink">Order #{r.orderNumber}</span>
                      {r.released && <span className="ml-2 text-xs text-graphite-700">given back</span>}
                      <span className="block text-xs text-graphite-700">{formatDateTime(r.createdAt, timezone)}</span>
                    </span>
                    <span className="font-bold text-navy-900 tabular">{formatMinor(r.amountMinor, currency)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-graphite-700">No order has used this code yet.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
