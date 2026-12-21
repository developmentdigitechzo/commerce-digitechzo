/**
 * Legal state transitions. The server rejects anything not listed here
 * (Visibility of System Status spec §13: "Reject impossible transitions server-side").
 */
import type { IntegrationStatus, OperationStatus, OrderStatus, PaymentStatus, StoreStatus } from "@/server/db/schema";
import { DomainError } from "./errors";

type Machine<S extends string> = Record<S, readonly S[]>;

export const storeTransitions: Machine<StoreStatus> = {
  draft: ["active", "archived"],
  pending_connection: ["active", "archived"],
  active: ["paused", "pending_connection", "archived"],
  paused: ["active", "archived"],
  archived: [],
};

export const integrationTransitions: Machine<IntegrationStatus> = {
  not_connected: ["authorization_pending"],
  authorization_pending: ["validating", "connected", "disconnected"],
  validating: ["connected", "attention_required", "disconnected"],
  syncing: ["connected", "degraded", "attention_required", "disconnected"],
  // "validating" from connected/attention_required/degraded: a connector's credentials were replaced and must be re-tested.
  connected: ["syncing", "attention_required", "degraded", "disconnected", "validating"],
  attention_required: ["connected", "reconnecting", "disconnected", "validating"],
  degraded: ["connected", "attention_required", "disconnected", "validating"],
  reconnecting: ["connected", "attention_required", "disconnected"],
  disconnected: ["reconnecting", "authorization_pending"],
};

export const operationTransitions: Machine<OperationStatus> = {
  queued: ["in_progress", "cancelled", "paused"],
  // cancelled/paused from in_progress: a worker honours a stop rule / pause at a safe checkpoint.
  in_progress: [
    "completed",
    "partially_completed",
    "failed",
    "waiting_external",
    "needs_attention",
    "queued",
    "cancelled",
    "paused",
  ],
  waiting_external: ["in_progress", "completed", "failed", "needs_attention"],
  paused: ["queued", "cancelled"],
  needs_attention: ["queued", "cancelled"],
  failed: ["queued"],
  partially_completed: ["queued"],
  completed: [],
  cancelled: [],
};

/** Orders move forward one step at a time; cancellation is only possible before shipping. */
export const orderTransitions: Machine<OrderStatus> = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

/** "refunded" is only a recorded status: no money is moved by this system. */
export const paymentTransitions: Machine<PaymentStatus> = {
  pay_on_delivery: ["paid", "failed", "cancelled"],
  awaiting_payment: ["paid", "failed", "cancelled"],
  paid: ["refunded"],
  failed: [],
  cancelled: [],
  refunded: [],
};

/** Returns and exchanges. Rejected, refunded and exchanged are final. */
export type ReturnState = "requested" | "approved" | "rejected" | "received" | "refunded" | "exchanged";
export const returnTransitions: Machine<ReturnState> = {
  requested: ["approved", "rejected"],
  approved: ["received"],
  received: ["refunded", "exchanged"],
  rejected: [],
  refunded: [],
  exchanged: [],
};

export function canTransition<S extends string>(machine: Machine<S>, from: S, to: S): boolean {
  return machine[from]?.includes(to) ?? false;
}

export function assertTransition<S extends string>(machine: Machine<S>, from: S, to: S, entity: string): void {
  if (!canTransition(machine, from, to)) {
    throw new DomainError("invalid_transition", `${entity} cannot move from "${from}" to "${to}".`);
  }
}
