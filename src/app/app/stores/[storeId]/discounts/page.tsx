import Link from "next/link";
import { listCategories, listProducts } from "@/server/modules/catalogue";
import { listDiscounts } from "@/server/modules/discounts";
import type { Discount } from "@/server/db/schema";
import { toggleDiscountAction } from "@/server/actions/commerce";
import { can } from "@/server/tenancy/permissions";
import { ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Card, EmptyState, PageHeader, SectionTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { CommerceTabs, Pill, loadCommercePage } from "../commerce-shared";
import { DiscountForm } from "./discount-form";

export const metadata = { title: "Discount codes" };

/** What a code is doing right now, in one word. */
function discountStates(rows: Discount[]): Map<string, string> {
  const now = Date.now();
  return new Map(
    rows.map((d) => [
      d.id,
      !d.enabled ? "Off" : d.endsAt && d.endsAt.getTime() <= now ? "Ended" : d.startsAt && d.startsAt.getTime() > now ? "Scheduled" : d.usageLimit !== null && d.usedCount >= d.usageLimit ? "Used up" : "On",
    ]),
  );
}

export default async function DiscountsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Discount codes", "discounts.read");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, crumbs, currency, timezone } = page;
  const canManage = can(ctx.role, "discounts.manage");
  const [rows, products, categories] = await Promise.all([
    listDiscounts(db, ctx, store.id),
    canManage ? listProducts(db, ctx, store.id, { limit: 200 }).then((r) => r.rows.map((p) => ({ id: p.id, name: p.name }))) : Promise.resolve([]),
    canManage ? listCategories(db, ctx, store.id).then((r) => r.map((c) => ({ id: c.id, name: c.name }))) : Promise.resolve([]),
  ]);
  const states = discountStates(rows);
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="Discount codes" description="Codes shoppers type in the cart or at checkout. One code per order. The discount is worked out by the server, never by the shopper's browser." />
      <CommerceTabs storeId={store.id} current="discounts" />
      <div className="grid gap-5 lg:grid-cols-[1fr_24rem] lg:items-start">
        <div>
          {rows.length === 0 ? (
            <EmptyState title="No discount codes yet" body="Nothing is discounted until you create a code and it is on." />
          ) : (
            <Card>
              <ul className="divide-y divide-graphite-200" data-testid="discount-list">
                {rows.map((d) => {
                  const state = states.get(d.id) ?? "Off";
                  return (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="discount-row">
                      <div className="min-w-0">
                        <Link href={`/app/stores/${store.id}/discounts/${d.id}`} className="font-mono text-sm font-semibold text-accent-700 hover:underline">
                          {d.code}
                        </Link>{" "}
                        <Pill tone={state === "On" ? "on" : "off"}>{state}</Pill>
                        <p className="text-sm text-graphite-700">
                          {d.type === "percentage" ? `${d.value / 100}% off` : `${formatMinor(d.value, currency)} off`}
                          {d.minOrderMinor > 0 ? ` · minimum ${formatMinor(d.minOrderMinor, currency)}` : ""}
                          {d.appliesTo !== "all" ? ` · selected ${d.appliesTo}` : ""}
                        </p>
                        <p className="text-xs text-graphite-500">
                          Used {d.usedCount}
                          {d.usageLimit !== null ? ` of ${d.usageLimit}` : ""} time{d.usedCount === 1 && d.usageLimit === null ? "" : "s"}
                          {d.endsAt ? ` · ends ${formatDateTime(d.endsAt, timezone)}` : ""}
                        </p>
                      </div>
                      {canManage && (
                        <ActionForm action={toggleDiscountAction} className="flex flex-col items-end gap-1">
                          <input type="hidden" name="storeId" value={store.id} />
                          <input type="hidden" name="discountId" value={d.id} />
                          <input type="hidden" name="enabled" value={d.enabled ? "false" : "true"} />
                          <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">{d.enabled ? "Turn off" : "Turn on"}</SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
        {canManage ? (
          <Card>
            <div className="border-b border-graphite-200 px-4 py-3"><SectionTitle icon="settings">New discount code</SectionTitle></div>
            <div className="px-4 py-4">
              <DiscountForm
                storeId={store.id}
                currency={currency}
                timezone={timezone}
                products={products}
                categories={categories}
                initial={{ code: "", type: "percentage", value: "", minOrder: "", startsAt: "", endsAt: "", usageLimit: "", perCustomerLimit: "", appliesTo: "all", productIds: [], categoryIds: [], enabled: true }}
              />
            </div>
          </Card>
        ) : (
          <p className="text-sm text-graphite-700">Your role can view discount codes but not change them.</p>
        )}
      </div>
    </>
  );
}
