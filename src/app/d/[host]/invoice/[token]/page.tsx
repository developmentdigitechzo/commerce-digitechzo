import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { BuyerInvoice, buyerInvoiceMetadata } from "@/components/commerce/buyer-invoice";
import { loadStoreByHost } from "@/components/storefront/load";
import { normalizeRequestHost } from "@/lib/hostname";

export const metadata = buyerInvoiceMetadata;

/** Buyer's printable invoice on the merchant's own (verified) domain. Non-canonical hosts get a 404 here; the order page link always uses the canonical host. */
export default async function CustomDomainInvoicePage({ params }: { params: Promise<{ host: string; token: string }> }) {
  const { host, token } = await params;
  let hostname: string;
  try {
    hostname = normalizeRequestHost(decodeURIComponent(host));
  } catch {
    notFound();
  }
  const r = await loadStoreByHost(hostname);
  if (!r || r.kind === "redirect") notFound();
  const hostMode = (await headers()).get("x-sf-mode") === "host";
  return <BuyerInvoice storeId={r.store.id} token={token} backHref={`${hostMode ? "" : `/d/${hostname}`}/order/${token}`} />;
}
