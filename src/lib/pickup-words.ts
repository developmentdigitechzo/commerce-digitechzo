/** An order the buyer collects: the same saved states as a delivery, in words that fit. */
export const PICKUP_STATUS_TEXT: Record<string, string> = { shipped: "Ready to collect", delivered: "Collected" };

interface MaybePickup {
  shippingMethod?: { kind: string } | null;
  source?: string;
}

/** A counter sale is stored as collected too, but it was handed over at the till and keeps its own words. */
export const isPickup = (o: MaybePickup) => o.shippingMethod?.kind === "pickup" && o.source !== "counter";

/** Status badge for one order, in pickup words when the buyer collects it. */
export function orderBadge<M extends { label: string; hint?: string }>(o: MaybePickup & { status: string }, base: Record<string, M>): M {
  const meta = base[o.status]!;
  const label = isPickup(o) ? PICKUP_STATUS_TEXT[o.status] : undefined;
  return label ? { ...meta, label, hint: o.status === "shipped" ? "The order waits at the store for the customer." : "The customer collected the order." } : meta;
}

/** Saved in place of an address when none was given for a pickup order. */
export const PICKUP_ADDRESS_LINE = "Collected from the store";
