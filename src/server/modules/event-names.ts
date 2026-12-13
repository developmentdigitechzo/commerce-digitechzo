/** Allow-listed canonical event names (PRD §8.3–8.4, Business Logic §6.4). */
export const EVENT_NAMES = [
  "test_event",
  "product_viewed",
  "search_performed",
  "add_to_cart",
  "remove_from_cart",
  "checkout_started",
  "customer_identified",
  "order_created",
  "payment_completed",
  "order_completed",
  "order_cancelled",
  "refund_created",
] as const;

export type EventName = (typeof EVENT_NAMES)[number];
