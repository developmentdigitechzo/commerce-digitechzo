import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { setActiveStore } from "@/server/modules/accounts";
import { isDomainError } from "@/server/modules/errors";

/**
 * The store on screen becomes the active store, so the assistant and the Overview work on what the merchant is looking at.
 * setActiveStore checks the tenant again; a missing or foreign id changes nothing and the page itself answers 404.
 */
export default async function StoreLayout({ children, params }: { children: React.ReactNode; params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { session } = await requireContext();
  if (session.activeStoreId !== storeId && /^[0-9a-f-]{36}$/.test(storeId)) {
    try {
      await setActiveStore(await getDb(), session.sessionId, storeId);
    } catch (e) {
      if (!isDomainError(e)) console.error("[store] could not remember the open store", e);
    }
  }
  return children;
}
