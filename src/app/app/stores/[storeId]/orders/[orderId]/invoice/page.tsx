import { notFound } from "next/navigation";
import { InvoiceDocument } from "@/components/commerce/invoice-document";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getInvoiceForMerchant } from "@/server/modules/order-invoice";

export const metadata = { title: "Invoice" };

export default async function MerchantInvoicePage({ params }: { params: Promise<{ storeId: string; orderId: string }> }) {
  const { storeId, orderId } = await params;
  const { ctx } = await requireContext();
  const invoice = await getInvoiceForMerchant(await getDb(), ctx, storeId, orderId).catch((e) => {
    if (isDomainError(e)) notFound();
    throw e;
  });
  return <InvoiceDocument invoice={invoice} backHref={`/app/stores/${storeId}/orders/${orderId}`} />;
}
