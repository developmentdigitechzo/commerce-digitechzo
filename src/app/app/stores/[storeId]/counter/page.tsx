import { randomUUID } from "node:crypto";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { Panel } from "@/components/commerce/pieces";
import { listCounterSales, searchCounterItems } from "@/server/modules/counter";
import { can } from "@/server/tenancy/permissions";
import { loadCommercePage } from "../commerce-shared";
import { CounterScreen } from "./counter-screen";

export const metadata = { title: "Counter billing" };
export const dynamic = "force-dynamic";

const TENDER_LABEL: Record<string, string> = { cash: "Cash", card: "Card at counter", upi: "UPI at counter" };
const TENDER_ICON: Record<string, IconName> = { cash: "billing", card: "lock", upi: "bolt" };

export default async function CounterPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "Counter billing", "counter.bill");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, currency, timezone } = page;
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Counter billing" }];
  const recent = await listCounterSales(db, ctx, store.id, { limit: 8 });
  const ready = Boolean(store.currency);
  const quick = ready ? await searchCounterItems(db, ctx, store.id, "") : [];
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
        <CounterScreen storeId={store.id} currency={currency} billKey={`bill_${randomUUID()}`} quick={quick} />
      )}
      <Panel title="Recent counter bills" icon="pending" hue="hue-coral" className="mt-8">
        {recent.length === 0 ? (
          <p className="text-sm text-graphite-700" data-testid="recent-empty">No counter bills yet.</p>
        ) : (
          <ul className="stagger grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4" data-testid="recent-bills">
            {recent.map((b) => (
              <li key={b.orderId}>
                <Link
                  href={`/app/stores/${store.id}/counter/bills/${b.orderId}`}
                  className={cx("flex h-full items-center gap-3 rounded-2xl p-3 transition-transform duration-200 ease-spring hover:-translate-y-0.5 active:scale-[0.97]", b.voided ? "bg-graphite-100" : "bg-hue-soft")}
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-hue-ink"><Icon name={TENDER_ICON[b.tender] ?? "billing"} /></span>
                  <span className="min-w-0">
                    <span className={cx("block text-lg font-extrabold leading-6 tracking-tight text-navy-900 tabular", b.voided && "line-through decoration-2")}>{formatMinor(b.totalMinor, b.currency)}</span>
                    <span className="block text-xs font-semibold text-navy-900">Bill #{b.orderNumber}{b.voided && <span className="ml-1.5 rounded-full bg-danger-50 px-2 py-0.5 text-danger-700">Voided</span>}</span>
                    <span className="block text-xs text-graphite-700">{b.itemCount} item{b.itemCount === 1 ? "" : "s"} · {TENDER_LABEL[b.tender] ?? b.tender}</span>
                    <span className="block text-xs text-graphite-700">{formatDateTime(b.placedAt, timezone)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
