import Link from "@/components/link";
import { listCategories, listProducts } from "@/server/modules/catalogue";
import { listDiscounts } from "@/server/modules/discounts";
import type { Discount } from "@/server/db/schema";
import { toggleDiscountAction } from "@/server/actions/commerce";
import { can } from "@/server/tenancy/permissions";
import { ActionForm } from "@/components/commerce/action-form";
import { SubmitButton } from "@/components/submit-button";
import { EmptyState, PageHeader, cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { loadCommercePage } from "../commerce-shared";
import { OnPill, Panel, SetupTabs } from "@/components/commerce/pieces";
import { Ticket } from "@/components/commerce/ticket";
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
      <div className="hue-pink">
        <SetupTabs storeId={store.id} current="discounts" />
        <div className="grid gap-6 xl:grid-cols-[1fr_26rem] xl:items-start">
          {rows.length === 0 ? (
            <EmptyState title="No discount codes yet" body="Nothing is discounted until you create a code and it is on." />
          ) : (
            <ul className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2" data-testid="discount-list">
              {rows.map((d) => {
                const state = states.get(d.id) ?? "Off";
                const amount = d.type === "percentage" ? `${d.value / 100}%` : formatMinor(d.value, currency);
                return (
                  <li key={d.id} className="min-w-0" data-testid="discount-row">
                    <Ticket
                      off={state !== "On"}
                      offer={
                        <>
                          <span className={cx("max-w-full break-words font-extrabold leading-none tracking-[-0.04em] tabular", amount.length > 8 ? "text-lg" : amount.length > 4 ? "text-2xl" : "text-[2.5rem]")}>{amount}</span>
                          <span className="mt-1 text-sm font-bold">off</span>
                        </>
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <Link href={`/app/stores/${store.id}/discounts/${d.id}`} className="inline-flex min-h-11 min-w-0 items-center break-all rounded-lg border-2 border-dashed border-hue bg-hue-soft px-3 font-mono text-base font-bold text-hue-ink transition-transform duration-200 ease-spring hover:scale-[1.03] active:scale-95">
                          {d.code}
                        </Link>
                        <OnPill on={state === "On"}>{state}</OnPill>
                      </div>
                      <p className="mt-2 text-sm text-navy-900">
                        {[d.minOrderMinor > 0 ? `Orders from ${formatMinor(d.minOrderMinor, currency)}` : "Any order", d.appliesTo !== "all" ? `selected ${d.appliesTo}` : null].filter(Boolean).join(" · ")}
                      </p>
                      <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
                        <p className="text-xs text-graphite-700">
                          Used {d.usedCount}
                          {d.usageLimit !== null ? ` of ${d.usageLimit}` : ""} time{d.usedCount === 1 && d.usageLimit === null ? "" : "s"}
                          {state === "Scheduled" && d.startsAt ? <span className="block">Starts {formatDateTime(d.startsAt, timezone)}</span> : ""}
                          {d.endsAt ? <span className="block">Ends {formatDateTime(d.endsAt, timezone)}</span> : ""}
                        </p>
                        {canManage && (
                          <ActionForm action={toggleDiscountAction} className="flex flex-col items-end gap-1">
                            <input type="hidden" name="storeId" value={store.id} />
                            <input type="hidden" name="discountId" value={d.id} />
                            <input type="hidden" name="enabled" value={d.enabled ? "false" : "true"} />
                            <SubmitButton variant="secondary" size="sm" className="rounded-full" pendingLabel="Saving…">{d.enabled ? "Turn off" : "Turn on"}</SubmitButton>
                          </ActionForm>
                        )}
                      </div>
                    </Ticket>
                  </li>
                );
              })}
            </ul>
          )}
          {canManage ? (
            <Panel title="New discount code" icon="discounts">
              <DiscountForm
                storeId={store.id}
                currency={currency}
                timezone={timezone}
                products={products}
                categories={categories}
                initial={{ code: "", type: "percentage", value: "", minOrder: "", startsAt: "", endsAt: "", usageLimit: "", perCustomerLimit: "", appliesTo: "all", productIds: [], categoryIds: [], enabled: true }}
              />
            </Panel>
          ) : (
            <p className="text-sm text-graphite-700">Your role can view discount codes but not change them.</p>
          )}
        </div>
      </div>
    </>
  );
}
