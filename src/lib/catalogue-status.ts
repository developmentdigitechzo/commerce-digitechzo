import type { StatusMeta } from "./status";

export const productStatusMeta = {
  draft: { label: "Draft", tone: "neutral", icon: "circle", hint: "Not visible to customers. Activate it when it is ready." },
  active: { label: "Active", tone: "success", icon: "check", hint: "Counts toward the store's setup checklist and can be sold." },
  archived: { label: "Archived", tone: "neutral", icon: "x", hint: "Hidden from the default product list. Restore it to use it again." },
} as const satisfies Record<string, StatusMeta>;

export type StockLevel = "untracked" | "out" | "low" | "ok";
export const LOW_STOCK_THRESHOLD = 5;

export const stockLevelMeta = {
  untracked: { label: "Not tracked", tone: "neutral", icon: "circle", hint: "Stock tracking is off for this item." },
  out: { label: "Out of stock", tone: "danger", icon: "x", hint: "No units on hand." },
  low: { label: "Low stock", tone: "warning", icon: "alert", hint: `${LOW_STOCK_THRESHOLD} or fewer units on hand.` },
  ok: { label: "In stock", tone: "success", icon: "check", hint: "Units are available." },
} as const satisfies Record<StockLevel, StatusMeta>;

export function stockLevel(onHand: number | null): StockLevel {
  if (onHand === null) return "untracked";
  if (onHand <= 0) return "out";
  if (onHand <= LOW_STOCK_THRESHOLD) return "low";
  return "ok";
}
