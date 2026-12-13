/**
 * Labels for order and payment states (pure data; safe for server and client code).
 * Kept apart from status.ts so the orders module and the UI can evolve independently.
 * Wording is truthful: cash on delivery is "Pay on delivery", never "Paid", until cash is collected.
 */
import type { StatusMeta } from "./status";

export const orderStatusMeta = {
  placed: { label: "Placed", tone: "info", icon: "clock", hint: "Order received. Waiting for you to confirm it." },
  confirmed: { label: "Confirmed", tone: "progress", icon: "dot", hint: "Order confirmed. Next: pack it." },
  packed: { label: "Packed", tone: "progress", icon: "dot", hint: "Order packed. Next: hand it to the courier." },
  shipped: { label: "Shipped", tone: "progress", icon: "dot", hint: "Order is on its way to the customer." },
  delivered: { label: "Delivered", tone: "success", icon: "check", hint: "Order delivered to the customer." },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "x", hint: "Order cancelled. Stock was returned to the shelf." },
} as const satisfies Record<string, StatusMeta>;

export const paymentStatusMeta = {
  pay_on_delivery: { label: "Pay on delivery", tone: "warning", icon: "clock", hint: "Cash has not been collected yet." },
  awaiting_payment: { label: "Awaiting payment", tone: "warning", icon: "clock", hint: "Waiting for a verified payment confirmation." },
  paid: { label: "Paid", tone: "success", icon: "check", hint: "Payment verified or cash collected." },
  failed: { label: "Payment failed", tone: "danger", icon: "alert", hint: "The payment did not go through." },
  cancelled: { label: "Payment cancelled", tone: "neutral", icon: "x", hint: "The order was cancelled before payment." },
  refunded: { label: "Refunded", tone: "neutral", icon: "x", hint: "A refund was recorded. DigiTechzo moves no money; refund outside the system." },
} as const satisfies Record<string, StatusMeta>;
