import type { CreatePaymentResult, PaymentProvider, VerifiedPayment } from "./types";

/** Cash on delivery: nothing is collected online, so nothing can be confirmed online. */
export const codProvider: PaymentProvider = {
  id: "cod",
  online: false,
  async createPayment(): Promise<CreatePaymentResult> {
    return { providerReference: null, status: "pay_on_delivery" };
  },
  async verifyConfirmation(): Promise<VerifiedPayment | null> {
    // Cash is marked collected by a merchant (markCashCollected), never by an external confirmation.
    return null;
  },
};
