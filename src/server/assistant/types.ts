import type { z } from "zod";
import type { Db } from "@/server/db/factory";
import type { Store } from "@/server/db/schema";
import type { Action, TenantContext } from "@/server/tenancy/permissions";
import type { AssistantCard, ConfirmationCard } from "@/lib/assistant-types";

export type ActionRisk = "read" | "write" | "destructive";

/** Everything an executor may use. There is deliberately no raw SQL access pattern here: executors call domain modules. */
export interface ActionEnv {
  db: Db;
  ctx: TenantContext;
  /** The store the merchant is working in (session's active store), if any. Already tenant-checked. */
  activeStoreId: string | null;
  now: Date;
  /** Unique per executed step; recorded in the audit row. */
  idempotencyKey: string;
  /** Lets the web layer make a newly created store the active one for this session. */
  onStoreCreated?: (storeId: string) => Promise<void>;
}

export type ActionOutcome =
  | {
      status: "done";
      /** Short, truthful, human sentence(s). Written by our code from the module's return value. */
      summary: string;
      cards?: AssistantCard[];
      /** Compact facts for the model. NEVER customer names, emails, phones or addresses. */
      data?: Record<string, unknown>;
      /** Audit target (ids only). */
      target?: { type: string; id: string; storeId?: string | null };
      suggestions?: string[];
      /** Conversation memory to keep (e.g. nothing) or clear. */
    }
  | {
      /** A question for the merchant; `remember` keeps the partial input so the next message can complete it. */
      status: "clarify";
      summary: string;
      remember?: { input: Record<string, unknown>; missing: string };
      suggestions?: string[];
    }
  | { status: "not_available"; summary: string; suggestions?: string[] };

export interface AssistantAction<S extends z.ZodType = z.ZodType> {
  /** Stable id, `module.verb`. */
  name: string;
  /** Short label for step status, e.g. "Checking orders". */
  title: string;
  /** What it does, for the model. Plain and specific. */
  description: string;
  input: S;
  /** Permission needed (checked by the orchestrator for a polite refusal; the module checks again). */
  permission: Action;
  risk: ActionRisk;
  /** Force a confirmation card even for a "write" (money, publish, anything hard to undo). Destructive always confirms. */
  confirm?: boolean | ((input: z.output<S>) => boolean);
  /**
   * Builds the confirmation card (exact change + target). Runs read-only lookups through domain modules.
   * May return a clarify/not_available outcome instead (e.g. the product name matched nothing).
   */
  preview?: (env: ActionEnv, input: z.output<S>) => Promise<ConfirmationCard | Exclude<ActionOutcome, { status: "done" }>>;
  execute: (env: ActionEnv, input: z.output<S>) => Promise<ActionOutcome>;
}

export type AnyAction = AssistantAction<z.ZodType>;

/** A group of actions owned by one module; one file each under actions/. */
export interface ActionModule {
  module: string;
  actions: AnyAction[];
}

export function defineAction<S extends z.ZodType>(a: AssistantAction<S>): AnyAction {
  return a as unknown as AnyAction;
}

export type { Store };

/* ------------------------------------------------------------ model protocol */

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

/** What a model provider returns for one round, serialised as JSON text through the AI gateway. */
export interface ModelTurn {
  toolCalls: ToolCall[];
  /** Plain reply when no tool is needed (a question, or "I can't do that yet"). */
  reply?: string;
  /** For the rules provider: what kind of reply this is. */
  replyKind?: "clarify" | "not_available" | "info";
  /** Quick-reply chips to offer with the reply. */
  suggestions?: string[];
  /** Slot-filling memory the provider wants kept (rules provider). */
  remember?: { action: string; input: Record<string, unknown>; missing: string } | null;
  /**
   * Opaque provider content of this turn (tool call ids, thought signatures). Echoed back to the SAME
   * adapter on the next round so it can replay its own message exactly. Never stored, never shown.
   */
  raw?: unknown;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the input (object). */
  parameters: Record<string, unknown>;
}
