import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { BuyerInvoice, buyerInvoiceMetadata } from "@/components/commerce/buyer-invoice";
import { loadPublicStore } from "@/components/storefront/load";

export const metadata = buyerInvoiceMetadata;

/** Buyer's printable invoice, reached from the private order page. The store comes from the slug, the order from the token. */
export default async function BuyerInvoicePage({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  const store = await loadPublicStore(slug.toLowerCase());
  if (!store) notFound();
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return <BuyerInvoice storeId={store.id} token={token} backHref={`${hostMode ? "" : `/s/${store.slug}`}/order/${token}`} />;
}
