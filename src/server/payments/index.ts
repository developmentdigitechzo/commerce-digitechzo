import { DomainError } from "@/server/modules/errors";
import { codProvider } from "./cod";
import { FakePaymentProvider, fakeProviderAvailable } from "./fake";
import type { PaymentProvider, PaymentProviderId } from "./types";

export * from "./types";
export { codProvider } from "./cod";
export { FakePaymentProvider, fakeProviderAvailable, type FakeConfirmationEvidence } from "./fake";

/** Process-wide fake provider (dev/tests). State lives in memory only. */
export const fakePaymentProvider = new FakePaymentProvider();

export function getPaymentProvider(id: PaymentProviderId): PaymentProvider {
  if (id === "cod") return codProvider;
  if (id === "fake") {
    if (!fakeProviderAvailable()) throw new DomainError("unavailable", "The test payment provider is not available in production.");
    return fakePaymentProvider;
  }
  throw new DomainError("validation", "Unknown payment provider.");
}

/**
 * The provider used for "pay online" today, or null when none is available. No real provider exists
 * (founder decision D-02), so production has none and online payment is reported as unavailable.
 */
export function onlinePaymentProviderId(): PaymentProviderId | null {
  return fakeProviderAvailable() ? "fake" : null;
}
