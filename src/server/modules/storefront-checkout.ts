import type { Db } from "@/server/db/factory";
import type { Store } from "@/server/db/schema";
import { readCommerceSettings } from "./order-settings";
import { methodsAvailable } from "./order-quote";

/**
 * Which payment methods this store really offers right now (settings AND an available provider).
 * Public, read-only, scoped by the store's own tenant. The product page uses it to decide whether
 * to show "Add to cart" or an honest "ordering is not available" note.
 */
export async function getPublicPaymentMethods(db: Db, store: Pick<Store, "id" | "tenantId">): Promise<{ cod: boolean; online: boolean }> {
  return methodsAvailable(await readCommerceSettings(db, store.tenantId, store.id));
}
