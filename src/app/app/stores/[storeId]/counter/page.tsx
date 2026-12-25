import { randomUUID } from "node:crypto";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { listCounterSales } from "@/server/modules/counter";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../commerce-shared";
import { CounterScreen } from "./counter-screen";

export const metadata = { title: "Counter billing" };
export const dynamic = "force-dynamic";

const TENDER_LABEL: Record<string, string> = { cash: "Cash", card: "Card at counter", upi: "UPI at counter" };

export default async function CounterPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Counter billing", "counter.bill");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, currency, timezone } = page;
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Counter billing" }];
  const recent = await listCounterSales(db, ctx, store.id, { limit: 8 });
  const ready = Boolean(store.currency);
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Counter billing"
        description="Bill a customer at the shop counter. It uses the same prices, tax, discount codes and stock as your online store."
        actions={
          <>
            {can(ctx.role, "stock.audit") && <ButtonLink href={`/app/stores/${store.id}/stock-audit`} variant="secondary">Stock count</ButtonLink>}
            <ButtonLink href={`/app/stores/${store.id}/day-close`} variant="secondary">Day close</ButtonLink>
          </>
        }
      />
      {!ready ? (
        <EmptyState title="Set the store currency first" body="Counter bills need a currency." action={<ButtonLink href={`/app/stores/${store.id}/settings`} variant="secondary">Open settings</ButtonLink>} />
      ) : (
        <CounterScreen storeId={store.id} currency={currency} billKey={`bill_${randomUUID()}`} />
      )}
      <Card className="mt-8">
        <div className="border-b border-graphite-200 px-4 py-3 text-sm font-semibold text-navy-900">Recent counter bills</div>
        {recent.length === 0 ? (
          <p className="px-4 py-4 text-sm text-graphite-600" data-testid="recent-empty">No counter bills yet.</p>
        ) : (
          <ul className="divide-y divide-graphite-200" data-testid="recent-bills">
            {recent.map((b) => (
              <li key={b.orderId}>
                <Link href={`/app/stores/${store.id}/counter/bills/${b.orderId}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-graphite-50">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-graphite-900">
                      Bill #{b.orderNumber}
                      {b.voided && <span className="ml-2 rounded border border-danger-700/30 bg-danger-50 px-1.5 py-0.5 text-xs text-danger-700">Voided</span>}
                    </span>
                    <span className="block text-xs text-graphite-600">{formatDateTime(b.placedAt, timezone)} · {b.itemCount} item{b.itemCount === 1 ? "" : "s"} · {TENDER_LABEL[b.tender] ?? b.tender}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-navy-900">{formatMinor(b.totalMinor, b.currency)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
