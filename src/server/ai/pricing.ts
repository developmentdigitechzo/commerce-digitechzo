import { and, desc, eq, lte } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { aiPricing } from "@/server/db/schema";

export interface PriceRow {
  id: string;
  inputMicrosPerMTok: number;
  outputMicrosPerMTok: number;
  currency: string;
}

/** Latest pricing version effective at `at`, or null when none is configured. */
export async function findPricing(db: Db, provider: string, model: string, at: Date): Promise<PriceRow | null> {
  const [row] = await db
    .select({
      id: aiPricing.id,
      inputMicrosPerMTok: aiPricing.inputMicrosPerMTok,
      outputMicrosPerMTok: aiPricing.outputMicrosPerMTok,
      currency: aiPricing.currency,
    })
    .from(aiPricing)
    .where(and(eq(aiPricing.provider, provider), eq(aiPricing.model, model), lte(aiPricing.effectiveFrom, at)))
    .orderBy(desc(aiPricing.effectiveFrom))
    .limit(1);
  return row ?? null;
}

/** Cost in micro-units, rounded UP so estimates never understate spend. */
export function costMicros(price: PriceRow, inputUnits: number, outputUnits: number): number {
  return Math.ceil((inputUnits * price.inputMicrosPerMTok + outputUnits * price.outputMicrosPerMTok) / 1_000_000);
}

/**
 * Adds a pricing version. Deliberately NOT exposed to merchants or any server action:
 * platform operators supply values after verifying the provider's official pricing page.
 */
export async function addPricing(
  db: Db,
  input: {
    provider: string;
    model: string;
    inputMicrosPerMTok: number;
    outputMicrosPerMTok: number;
    currency: string;
    effectiveFrom: Date;
    verificationNote: string;
  },
): Promise<void> {
  const ints = [input.inputMicrosPerMTok, input.outputMicrosPerMTok];
  if (!ints.every((n) => Number.isSafeInteger(n) && n >= 0)) throw new Error("prices must be non-negative integers (micro-units per million tokens)");
  if (!/^[A-Z]{3,4}$/.test(input.currency)) throw new Error("currency must be an upper-case code such as USD");
  if (!input.verificationNote.trim()) throw new Error("verificationNote is required (where/when was this price verified?)");
  await db.insert(aiPricing).values(input);
}
