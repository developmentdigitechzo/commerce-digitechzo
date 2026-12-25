/**
 * Shared status vocabulary (Visibility of System Status spec §3, §7).
 * Pure data — safe for both server and client code.
 *
 * `tone` drives colour, but every status also has a text label and a distinct
 * icon shape so colour is never the only signal.
 */
export type Tone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";
export type StatusIcon = "circle" | "dot" | "spinner" | "check" | "alert" | "x" | "pause" | "unplug" | "clock";

export interface StatusMeta {
  label: string;
  tone: Tone;
  icon: StatusIcon;
  /** One-line plain-language explanation shown in tooltips / detail views. */
  hint: string;
}

export const integrationStatusMeta = {
  not_connected: { label: "Not connected", tone: "neutral", icon: "circle", hint: "No active connection." },
  authorization_pending: {
    label: "Waiting for first event",
    tone: "warning",
    icon: "clock",
    hint: "Credentials are issued. The connection is verified once your server sends a valid event.",
  },
  validating: { label: "Validating", tone: "progress", icon: "spinner", hint: "Checking credentials and permissions." },
  syncing: { label: "Syncing", tone: "progress", icon: "spinner", hint: "Data synchronization is in progress." },
  connected: { label: "Connected", tone: "success", icon: "check", hint: "A valid event was received and verified." },
  attention_required: {
    label: "Action required",
    tone: "warning",
    icon: "alert",
    hint: "The connection exists but needs your attention.",
  },
  degraded: { label: "Degraded", tone: "warning", icon: "alert", hint: "Some capabilities are failing." },
  reconnecting: { label: "Reconnecting", tone: "progress", icon: "spinner", hint: "Recovery is in progress." },
  disconnected: {
    label: "Disconnected",
    tone: "danger",
    icon: "unplug",
    hint: "Events are no longer accepted. Reconnect to resume.",
  },
} as const satisfies Record<string, StatusMeta>;

export const storeStatusMeta = {
  draft: { label: "Draft", tone: "neutral", icon: "circle", hint: "Not published. Complete the setup checklist." },
  pending_connection: {
    label: "Pending connection",
    tone: "warning",
    icon: "clock",
    hint: "Waiting for the external store to send a verified event (first connection, or after a disconnect/reconnect).",
  },
  active: { label: "Active", tone: "success", icon: "check", hint: "Store is live / connected." },
  paused: { label: "Paused", tone: "neutral", icon: "pause", hint: "Store is paused." },
  archived: { label: "Archived", tone: "neutral", icon: "x", hint: "Store is archived." },
} as const satisfies Record<string, StatusMeta>;

export const operationStatusMeta = {
  queued: { label: "Queued", tone: "info", icon: "clock", hint: "Accepted, waiting to start." },
  in_progress: { label: "In progress", tone: "progress", icon: "spinner", hint: "Processing now." },
  waiting_external: {
    label: "Waiting for external service",
    tone: "progress",
    icon: "clock",
    hint: "Waiting for a provider response.",
  },
  completed: { label: "Completed", tone: "success", icon: "check", hint: "Finished successfully." },
  partially_completed: {
    label: "Partially completed",
    tone: "warning",
    icon: "alert",
    hint: "Some parts failed. Review and retry the failed items.",
  },
  failed: { label: "Failed", tone: "danger", icon: "x", hint: "Did not complete." },
  needs_attention: { label: "Needs attention", tone: "warning", icon: "alert", hint: "Action is required." },
  paused: { label: "Paused", tone: "neutral", icon: "pause", hint: "Intentionally paused." },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "x", hint: "Stopped before completion." },
} as const satisfies Record<string, StatusMeta>;

export const eventStatusMeta = {
  received: { label: "Received", tone: "info", icon: "dot", hint: "Stored and awaiting processing." },
  processed: { label: "Processed", tone: "success", icon: "check", hint: "Processed." },
  failed: { label: "Failed", tone: "danger", icon: "x", hint: "Processing failed." },
} as const satisfies Record<string, StatusMeta>;

/* ------------------------------------------------------------------ orders (M6b) */

export type OrderStatusKey = "placed" | "confirmed" | "packed" | "shipped" | "delivered" | "cancelled";
export type PaymentStatusKey = "pay_on_delivery" | "awaiting_payment" | "paid" | "failed" | "cancelled" | "refunded";

export const orderStatusMeta: Record<OrderStatusKey, StatusMeta> = {
  placed: { label: "Placed", tone: "info", icon: "clock", hint: "The order was received and has not been confirmed by the store yet." },
  confirmed: { label: "Confirmed", tone: "progress", icon: "dot", hint: "The store confirmed the order." },
  packed: { label: "Packed", tone: "progress", icon: "dot", hint: "The store packed the order." },
  shipped: { label: "Shipped", tone: "progress", icon: "dot", hint: "The store marked the order as shipped." },
  delivered: { label: "Delivered", tone: "success", icon: "check", hint: "The store marked the order as delivered." },
  cancelled: { label: "Cancelled", tone: "neutral", icon: "x", hint: "The order was cancelled and its stock returned to the shelf." },
};

export const paymentStatusMeta: Record<PaymentStatusKey, StatusMeta> = {
  pay_on_delivery: { label: "Pay on delivery", tone: "info", icon: "clock", hint: "Cash is collected when the order is delivered. Nothing has been paid yet." },
  awaiting_payment: { label: "Awaiting payment", tone: "warning", icon: "clock", hint: "The online payment has not been confirmed yet." },
  paid: { label: "Paid", tone: "success", icon: "check", hint: "The payment was received. For cash and counter sales this is what the store recorded." },
  failed: { label: "Payment failed", tone: "danger", icon: "alert", hint: "The online payment failed." },
  cancelled: { label: "Payment cancelled", tone: "neutral", icon: "x", hint: "The payment was cancelled with the order." },
  refunded: { label: "Refund recorded", tone: "neutral", icon: "dot", hint: "The store recorded a refund. DigiTechzo does not move money." },
};

export const paymentMethodLabel = { cod: "Cash on delivery", online: "Online payment", counter: "Paid at the counter" } as const;
