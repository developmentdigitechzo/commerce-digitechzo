import Link from "next/link";
import { notFound } from "next/navigation";
import { listCategories, listProducts } from "@/server/modules/catalogue";
import { discountUsage } from "@/server/modules/discounts";
import { isDomainError } from "@/server/modules/errors";
import { can } from "@/server/tenancy/permissions";
import { Alert, Card, KeyValue, PageHeader, SectionTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { formatMinor, minorToMajorString } from "@/lib/money";
import { utcToZonedLocal } from "@/lib/zoned-time";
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
      <PageHeader breadcrumb={crumbs} title={`Code ${d.code}`} />
      {saved && <div className="mb-4"><Alert tone="success">Discount created.</Alert></div>}
      <div className="grid gap-5 lg:grid-cols-[1fr_22rem] lg:items-start">
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="settings">Details</SectionTitle></div>
          <div className="px-4 py-4">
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
        </Card>
        <Card>
          <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="analytics">Usage</SectionTitle></div>
          <dl className="grid gap-3 px-4 py-4 text-sm" data-testid="discount-usage">
            <KeyValue label="Orders using it now"><span data-testid="usage-active">{usage.activeUses}</span>{d.usageLimit !== null ? ` of ${d.usageLimit}` : ""}</KeyValue>
            <KeyValue label="Given back (cancelled or expired orders)">{usage.releasedUses}</KeyValue>
            <KeyValue label="Discount given"><span data-testid="usage-given">{formatMinor(usage.discountGivenMinor, currency)}</span></KeyValue>
          </dl>
          {usage.recent.length > 0 && (
            <ul className="divide-y divide-graphite-100 border-t border-graphite-200 text-sm">
              {usage.recent.map((r) => (
                <li key={r.orderId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span>
                    <Link href={`/app/stores/${store.id}/orders/${r.orderId}`} className="font-medium text-accent-700 hover:underline">Order #{r.orderNumber}</Link>
                    {r.released && <span className="ml-2 text-xs text-graphite-500">given back</span>}
                    <span className="block text-xs text-graphite-500">{formatDateTime(r.createdAt, timezone)}</span>
                  </span>
                  <span className="tabular-nums">{formatMinor(r.amountMinor, currency)}</span>
                </li>
              ))}
            </ul>
          )}
          {usage.recent.length === 0 && <p className="border-t border-graphite-200 px-4 py-3 text-sm text-graphite-500">No order has used this code yet.</p>}
        </Card>
      </div>
    </>
  );
}
