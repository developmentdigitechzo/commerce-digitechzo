/**
 * Payment adapter contract. Only two implementations exist: cash on delivery and a fake provider for
 * tests/dev. A real online provider needs founder approval (decision D-02) and is NOT built here.
 */
export type PaymentProviderId = "cod" | "fake";

export interface CreatePaymentRequest {
  tenantId: string;
  storeId: string;
  orderId: string;
  orderNumber: number;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
}

export interface CreatePaymentResult {
  /** Provider-side reference; null when the provider has none (cash on delivery). */
  providerReference: string | null;
  /** What is truthfully known right now: nothing is "paid" at creation. */
  status: "pay_on_delivery" | "awaiting_payment";
}

/** What a provider confirmed after verifying the evidence itself (signature, lookup, ...). */
export interface VerifiedPayment {
  providerReference: string;
  orderNumber: number;
  amountMinor: number;
  currency: string;
  outcome: "paid" | "failed";
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  /** True when the buyer pays through this provider before delivery. */
  readonly online: boolean;
  createPayment(req: CreatePaymentRequest): Promise<CreatePaymentResult>;
  /**
   * Verifies raw confirmation evidence (webhook body, return payload). Returns null when the evidence
   * cannot be verified. Must never trust unauthenticated fields.
   */
  verifyConfirmation(evidence: unknown): Promise<VerifiedPayment | null>;
}
