/**
 * Client-safe shapes shared by the assistant server code and the chat UI. No server imports.
 */

/** Truthful outcome of one assistant turn or one step inside it. */
export const TURN_STATUSES = ["done", "needs_confirmation", "failed", "not_permitted", "not_available", "clarify", "info", "cancelled"] as const;
export type TurnStatus = (typeof TURN_STATUSES)[number];

export type AssistantCard =
  | {
      kind: "orders_summary";
      title: string;
      total: number;
      byStatus: { label: string; count: number }[];
      byCurrency: { currency: string; orders: number; value: string }[];
      note: string;
      href?: string;
    }
  | { kind: "list"; title: string; items: { primary: string; secondary?: string; href?: string }[]; empty?: string; href?: string; hrefLabel?: string }
  | { kind: "product"; title: string; name: string; price: string; status: string; stock?: string; href: string }
  | { kind: "change"; title: string; rows: { label: string; before: string; after: string }[]; href?: string; hrefLabel?: string }
  | { kind: "colours"; title: string; before: string[]; after: string[]; note?: string; href?: string }
  | { kind: "checklist"; title: string; items: { label: string; state: "complete" | "not_started" | "unavailable" }[]; href?: string }
  | { kind: "link"; title: string; href: string; label: string }
  | { kind: "facts"; title: string; rows: { label: string; value: string }[]; href?: string; hrefLabel?: string };

export interface ConfirmationCard {
  title: string;
  /** What exactly will change, line by line. */
  lines: string[];
  /** The thing it applies to, e.g. `Product "Blue Kurta" in Aurora Goods`. */
  target: string;
  confirmLabel: string;
  danger: boolean;
}

export interface PendingView {
  id: string;
  expiresAt: string;
  card: ConfirmationCard;
  /** pending | executed | cancelled | expired | failed (as last known when the message was loaded). */
  state: string;
}

export interface StepView {
  action: string;
  /** Present-tense label shown while and after the step ran, e.g. "Checking today's orders". */
  label: string;
  status: TurnStatus;
}

export interface AssistantMessageView {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: string;
  status?: TurnStatus;
  steps?: StepView[];
  cards?: AssistantCard[];
  pending?: PendingView;
  suggestions?: string[];
  /** Plain note such as "Answered by the built-in assistant because your AI provider did not respond." */
  notice?: string;
}

export interface AssistantTurnResponse {
  conversationId: string;
  messages: AssistantMessageView[];
  /** A store this turn created: the next message is about it. */
  createdStoreId?: string;
}

export interface AssistantHistoryResponse {
  conversationId: string | null;
  messages: AssistantMessageView[];
  suggestions: string[];
  /** Which engine answers right now: "rules" (built in) or the configured provider label. */
  engine: { kind: "rules" | "merchant_key" | "platform"; label: string };
}

export const MAX_MESSAGE_CHARS = 1000;
