import { randomUUID } from "node:crypto";
import { getCommerceSettings } from "@/server/modules/order-settings";
import { listSellableVariants } from "@/server/modules/orders";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { loadCommercePage } from "../../commerce-shared";
import { ManualOrderForm } from "./manual-order-form";

export const metadata = { title: "New order" };
export const dynamic = "force-dynamic";

export default async function NewOrderPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const page = await loadCommercePage(storeId, "New order", "orders.create");
  if (page.blocked) return page.blocked;
  const { ctx, db, store, currency } = page;
  const crumbs = [
    { label: "Stores", href: "/app/stores" },
    { label: store.name, href: `/app/stores/${store.id}` },
    { label: "Orders", href: `/app/stores/${store.id}/orders` },
    { label: "New order" },
  ];
  const { pickupEnabled } = await getCommerceSettings(db, ctx, store.id);
  const items = await listSellableVariants(db, ctx, store.id);
  return (
    <>
      <PageHeader breadcrumb={crumbs} title="New order" description="Enter an order you took by phone, WhatsApp or in person. It uses the same prices, stock and tax rules as your storefront." />
      {items.length === 0 ? (
        <EmptyState title="No active products to sell" body="Add a product with at least one variant and set it to Active first." action={<ButtonLink href={`/app/stores/${store.id}/products`} variant="secondary">Go to products</ButtonLink>} />
      ) : (
        <div className="hue-coral">
          <ManualOrderForm storeId={store.id} currency={currency} defaultCountry={store.country ?? "IN"} items={items} pickupEnabled={pickupEnabled} idempotencyKey={`manual_${randomUUID()}`} />
        </div>
      )}
    </>
  );
}
