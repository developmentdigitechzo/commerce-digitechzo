import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getInvoiceByAccessToken } from "@/server/modules/order-invoice";
import { checkoutLimiters } from "@/server/security/public-limiters";
import { clientIp } from "@/server/security/rate-limit";
import { InvoiceDocument } from "./invoice-document";

/**
 * Buyer's invoice page. The private order-link token is the only proof, exactly like the order page: a
 * wrong, expired or foreign token is a plain 404. Rate limited per IP like the token lookup.
 */
export async function BuyerInvoice({ storeId, token, backHref }: { storeId: string; token: string; backHref: string }) {
  if (!(await checkoutLimiters.token.takeAsync(clientIp(await headers())))) {
    return <p className="p-8 text-sm">Too many requests. Please wait a moment and reload this page.</p>;
  }
  const invoice = await getInvoiceByAccessToken(await getDb(), storeId, token).catch((e) => {
    if (isDomainError(e)) notFound();
    throw e;
  });
  return <InvoiceDocument invoice={invoice} backHref={backHref} />;
}

export const buyerInvoiceMetadata = { title: "Invoice", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
