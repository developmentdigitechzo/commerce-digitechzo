/**
 * FakePaymentProvider: for tests and local development ONLY. It moves no money and calls no network.
 * Every method refuses to run when NODE_ENV is "production" so a fake confirmation can never mark a
 * real order paid. Confirmation evidence is HMAC-signed with a per-instance random secret, so
 * hand-made or tampered evidence is rejected exactly like a forged webhook would be.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { DomainError } from "@/server/modules/errors";
import type { CreatePaymentRequest, CreatePaymentResult, PaymentProvider, VerifiedPayment } from "./types";

/**
 * Never in production. Outside tests it must also be switched on explicitly (ALLOW_FAKE_PAYMENTS=true), so a
 * staging or preview server that forgot to set NODE_ENV=production cannot mark orders paid with fake evidence.
 */
export function fakeProviderAvailable(): boolean {
  const env = process.env.NODE_ENV;
  if (env === "production") return false;
  return env === "test" || process.env.ALLOW_FAKE_PAYMENTS === "true";
}

function assertAvailable(): void {
  if (!fakeProviderAvailable()) {
    throw new DomainError("unavailable", "The test payment provider is not available in production.");
  }
}

export interface FakeConfirmationEvidence {
  reference: string;
  orderNumber: number;
  amountMinor: number;
  currency: string;
  outcome: "paid" | "failed";
  signature: string;
}

const MAX_REFERENCES = 10_000;

export class FakePaymentProvider implements PaymentProvider {
  readonly id = "fake" as const;
  readonly online = true;
  private readonly secret = randomBytes(32);
  private readonly issued = new Map<string, { orderNumber: number; amountMinor: number; currency: string }>();

  async createPayment(req: CreatePaymentRequest): Promise<CreatePaymentResult> {
    assertAvailable();
    // Deterministic per idempotency key, so a retried creation yields the same reference.
    const reference = `fake_${createHmac("sha256", this.secret).update(`${req.storeId}|${req.idempotencyKey}`).digest("hex").slice(0, 24)}`;
    if (this.issued.size >= MAX_REFERENCES) this.issued.delete(this.issued.keys().next().value as string);
    this.issued.set(reference, { orderNumber: req.orderNumber, amountMinor: req.amountMinor, currency: req.currency });
    return { providerReference: reference, status: "awaiting_payment" };
  }

  private sign(e: Omit<FakeConfirmationEvidence, "signature">): string {
    return createHmac("sha256", this.secret)
      .update(`${e.reference}|${e.orderNumber}|${e.amountMinor}|${e.currency}|${e.outcome}`)
      .digest("hex");
  }

  /** Test helper standing in for "the provider calls us back". Overrides let tests simulate wrong amounts. */
  issueConfirmation(
    reference: string,
    opts: { outcome?: "paid" | "failed"; amountMinor?: number; orderNumber?: number } = {},
  ): FakeConfirmationEvidence {
    assertAvailable();
    const rec = this.issued.get(reference);
    if (!rec) throw new DomainError("not_found", "Unknown payment reference.");
    const body = {
      reference,
      orderNumber: opts.orderNumber ?? rec.orderNumber,
      amountMinor: opts.amountMinor ?? rec.amountMinor,
      currency: rec.currency,
      outcome: opts.outcome ?? "paid",
    };
    return { ...body, signature: this.sign(body) };
  }

  async verifyConfirmation(evidence: unknown): Promise<VerifiedPayment | null> {
    assertAvailable();
    if (!evidence || typeof evidence !== "object") return null;
    const e = evidence as Partial<FakeConfirmationEvidence>;
    if (
      typeof e.reference !== "string" ||
      typeof e.signature !== "string" ||
      typeof e.currency !== "string" ||
      !Number.isSafeInteger(e.orderNumber) ||
      !Number.isSafeInteger(e.amountMinor) ||
      (e.outcome !== "paid" && e.outcome !== "failed")
    ) {
      return null;
    }
    const body = { reference: e.reference, orderNumber: e.orderNumber!, amountMinor: e.amountMinor!, currency: e.currency, outcome: e.outcome };
    const expected = Buffer.from(this.sign(body), "hex");
    let given: Buffer;
    try {
      given = Buffer.from(e.signature, "hex");
    } catch {
      return null;
    }
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { providerReference: body.reference, orderNumber: body.orderNumber, amountMinor: body.amountMinor, currency: body.currency, outcome: body.outcome };
  }
}
