/**
 * ORCHESTRATOR — one assistant turn.
 *
 *   merchant message -> engine proposes tool call(s) -> Zod validation -> permission check
 *     -> read/write: execute through the domain module, then report the module's real result
 *     -> destructive / money / publish / anything proposed AFTER tool data was read: a confirmation card,
 *        executed only when the same user confirms in a separate turn.
 *
 * Rules this file enforces:
 *  - The reply never says "done" unless an executor returned success; the text of a change is written by
 *    our code from the module's return value, not by a model.
 *  - Tool results and merchant/customer text are data. They are wrapped before a model sees them, and a
 *    write a model proposes after reading tool data is never executed directly.
 *  - Bounded: at most MAX_TOOL_CALLS tool calls and MAX_ROUNDS engine calls per turn, capped output tokens,
 *    gateway timeouts. One idempotency key per executed step, one audit row per executed action.
 *  - Tenant and user come only from the server-resolved context. Store ids never come from a model.
 */
import { MAX_MESSAGE_CHARS, type AssistantCard, type AssistantHistoryResponse, type AssistantMessageView, type AssistantTurnResponse, type ConfirmationCard, type StepView, type TurnStatus } from "@/lib/assistant-types";
import type { AiMessage } from "@/server/ai/types";
import type { Db } from "@/server/db/factory";
import { recordAudit } from "@/server/modules/audit";
import { DomainError, isDomainError } from "@/server/modules/errors";
import { listStores } from "@/server/modules/stores";
import { listProducts } from "@/server/modules/catalogue";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { getRegistry, type ActionRegistry } from "./actions";
import { Halt } from "./actions/helpers";
import {
  addAssistantMessage,
  addUserMessage,
  cancelPending,
  claimPending,
  createPending,
  findReply,
  finishPending,
  getConversation,
  isLatestUserMessage,
  lastAssistantAskedToConfirm,
  reopenPending,
  livePending,
  loadHistory,
  openConversation,
  pendingState,
  recentUserTexts,
  saveConversationState,
  toView,
  type StoredResult,
} from "./conversations";
import { encodeState, encodeToolResults, parseTurn, SYSTEM_PROMPT, type ToolResultForModel } from "./providers/protocol";
import { describeEngine, resolveEngines, type Engine, type ResolveDeps, type ResolvedEngines } from "./providers/resolve";
import { UNKNOWN_REPLY, type RulesMemory } from "./providers/rules-parser";
import type { ActionEnv, ActionOutcome, AnyAction, ModelTurn } from "./types";

export const MAX_TOOL_CALLS = 6;
export const MAX_ROUNDS = 4;
const MAX_OUTPUT_TOKENS = 2048;
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

export interface TurnInput {
  conversationId?: string | null;
  text?: string;
  /** Browser-generated id of this message; a re-send with the same id never runs twice. */
  clientMessageId?: string;
  confirm?: { pendingId: string; decision: "confirm" | "cancel" };
}

export interface TurnEnv {
  activeStoreId: string | null;
  onStoreCreated?: (storeId: string) => Promise<void>;
}

export interface OrchestratorDeps extends ResolveDeps {
  registry?: ActionRegistry;
  engines?: ResolvedEngines;
  now?: () => Date;
}

type StepOutcome =
  | (ActionOutcome & { status: "done" | "clarify" | "not_available" })
  | { status: "failed" | "not_permitted"; summary: string; suggestions?: string[] };

const YES = /^(yes|y|ya|yeah|yep|ok|okay|confirm|confirmed|do it|go ahead|sure|proceed|yes please|yes confirm|ஆம்|ஆமா|ஆமாம்|சரி|செய்|aama|ama|aamaa|seri|sari|pannu|pannidu|ok pannu)[.! ]*$/iu;
const NO = /^(no|n|nope|cancel|don't|dont|do not|stop|never mind|nevermind|vendam|venda|illa|illai|வேண்டாம்|வேணாம்|இல்லை)[.! ]*$/iu;

function refusal(action: AnyAction): string {
  return `You do not have permission to do that (${action.title.toLowerCase()}). Ask a workspace owner or admin, or do it from an account that has access. Nothing was changed.`;
}

/** Card for a write that has no preview of its own (only reached when a model proposes it after reading tool data). */
function genericCard(action: AnyAction, input: Record<string, unknown>): ConfirmationCard {
  const lines = Object.entries(input)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .slice(0, 8)
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v.slice(0, 120) : JSON.stringify(v).slice(0, 120)}`);
  return { title: action.title, lines: lines.length ? lines : ["No details given."], target: "Your store", confirmLabel: "Confirm", danger: action.risk === "destructive" };
}

async function runAction(action: AnyAction, env: ActionEnv, input: unknown): Promise<StepOutcome> {
  try {
    return (await action.execute(env, input)) as StepOutcome;
  } catch (e) {
    return errorOutcome(action, e);
  }
}

function errorOutcome(action: AnyAction, e: unknown): StepOutcome {
  if (e instanceof Halt) return e.outcome;
  if (isDomainError(e)) {
    if (e.code === "forbidden") return { status: "not_permitted", summary: refusal(action) };
    const fields = e.fieldErrors ? ` ${Object.values(e.fieldErrors).slice(0, 3).join(" ")}` : "";
    return { status: "failed", summary: `That did not work: ${e.message}${fields} Nothing was changed.` };
  }
  console.error(`[assistant] action ${action.name} failed unexpectedly`, e instanceof Error ? e.name : "error");
  return { status: "failed", summary: "Something went wrong on our side while doing that, so I stopped. Please try again, or use the normal screen." };
}

async function audit(db: Db, ctx: TenantContext, action: AnyAction, outcome: Extract<StepOutcome, { status: "done" }>, extra: { idempotencyKey: string; conversationId: string; confirmed: boolean; engine: string }) {
  await recordAudit(db, {
    tenantId: ctx.tenantId,
    storeId: outcome.target?.storeId ?? null,
    actorType: "user",
    actorId: ctx.userId,
    action: "assistant.action",
    targetType: outcome.target?.type,
    targetId: outcome.target?.id,
    summary: { via: "assistant", action: action.name, risk: action.risk, confirmed: extra.confirmed, engine: extra.engine, idempotencyKey: extra.idempotencyKey, conversationId: extra.conversationId },
  });
}

interface Collected {
  steps: StepView[];
  cards: AssistantCard[];
  texts: string[];
  suggestions: string[];
  statuses: TurnStatus[];
  pending?: StoredResult["pending"];
  memory: RulesMemory | null;
  firstAction: string | null;
  executedWrite: boolean;
}

/** Runs the engine once through the gateway. Every call is a metered usage row. */
async function ask(engine: Engine, ctx: TenantContext, requestId: string, messages: AiMessage[]): Promise<ModelTurn> {
  const res = await engine.service.invoke(
    ctx,
    { requestId, featureKey: "assistant", taskType: "reasoning", messages, maxOutputTokens: MAX_OUTPUT_TOKENS, dataSensitivity: "internal", requiredCapabilities: ["tool_use"] },
    { permission: "assistant.use" },
  );
  return parseTurn(res.text);
}

/** After this a turn without a reply counts as interrupted; a turn that is still alive then stops before its next step. */
const TURN_ABANDONED_MS = 10 * 60_000;
const TURN_STOP_MS = 5 * 60_000;

function composeStatus(c: Collected): TurnStatus {
  if (c.pending) return "needs_confirmation";
  if (c.statuses.includes("clarify")) return "clarify";
  if (c.statuses.includes("done")) return "done";
  for (const s of ["not_permitted", "failed", "not_available"] as const) if (c.statuses.includes(s)) return s;
  return "info";
}

export async function runTurn(db: Db, ctx: TenantContext, env: TurnEnv, input: TurnInput, deps: OrchestratorDeps = {}): Promise<AssistantTurnResponse> {
  authorize(ctx, "assistant.use");
  const now = deps.now?.() ?? new Date();
  const registry = deps.registry ?? getRegistry();

  if (input.confirm) {
    if (!input.conversationId) throw new DomainError("validation", "The confirmation is missing its conversation.");
    const conv = await getConversation(db, ctx, input.conversationId);
    return resolveConfirmation(db, ctx, env, registry, conv.id, input.confirm.pendingId, input.confirm.decision, now, null);
  }

  const text = (input.text ?? "").replace(/\u0000/g, "").trim();
  if (!text) throw new DomainError("validation", "Type a message first.");
  if (text.length > MAX_MESSAGE_CHARS) throw new DomainError("validation", `That message is too long (max ${MAX_MESSAGE_CHARS} characters). Send it in smaller parts.`);
  if (input.clientMessageId !== undefined && !CLIENT_ID.test(input.clientMessageId)) throw new DomainError("validation", "The message id is not valid.");

  const conv = await openConversation(db, ctx, input.conversationId, env.activeStoreId);
  const { row: userRow, duplicate } = await addUserMessage(db, ctx, conv.id, text, input.clientMessageId ?? null);
  if (duplicate) {
    // Idempotent re-send: answer from the stored turn. Nothing runs a second time.
    const reply = await findReply(db, ctx, conv.id, userRow.id);
    if (!reply) {
      if (Date.now() - userRow.createdAt.getTime() < TURN_ABANDONED_MS) throw new DomainError("conflict", "That message is still being worked on. Give it a moment, then reload the chat.");
      // The server stopped mid-turn. Never re-run it (a step may already have happened): say so and unblock the chat.
      const lost = await addAssistantMessage(db, ctx, conv.id, {
        text: "This message was interrupted before I could finish, and I cannot tell how far it got. Please check the screen it was about, then send it again if it is still needed.",
        status: "failed",
        result: {},
        replyTo: userRow.id,
      });
      return { conversationId: conv.id, messages: [toView(userRow), toView(lost)] };
    }
    return { conversationId: conv.id, messages: [toView(userRow), toView(reply)] };
  }

  // A typed "yes" / "no" answers the one open confirmation. Handled here, never by a model.
  if (YES.test(text) || NO.test(text)) {
    const open = (await lastAssistantAskedToConfirm(db, ctx, conv.id)) ? await livePending(db, ctx, conv.id, now) : [];
    if (open.length === 1) {
      const res = await resolveConfirmation(db, ctx, env, registry, conv.id, open[0]!.id, YES.test(text) ? "confirm" : "cancel", now, userRow.id);
      return { conversationId: conv.id, messages: [toView(userRow), ...res.messages] };
    }
  }

  const engines = deps.engines ?? (await resolveEngines(db, ctx, registry.toolSpecs(), deps));
  const state = (conv.state ?? {}) as { memory?: RulesMemory | null };
  const stores = await listStores(db, ctx);
  const activeStore = stores.find((s) => s.id === env.activeStoreId) ?? (stores.length === 1 ? stores[0]! : null);
  const messages: AiMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "system",
      content: encodeState({ memory: state.memory ?? null, store: activeStore?.name ?? null, today: now.toISOString().slice(0, 10), earlier: await recentUserTexts(db, ctx, conv.id, userRow.id) }),
    },
    { role: "user", content: text },
  ];

  const c: Collected = { steps: [], cards: [], texts: [], suggestions: [], statuses: [], memory: null, firstAction: null, executedWrite: false };
  let engine: Engine = engines.primary ?? engines.rules;
  let notice = engines.warning;
  let modelReply: string | undefined;
  let modelReplyKind: ModelTurn["replyKind"];
  let calls = 0;
  let onlyReads = true;
  let stop = false;
  const startedAt = Date.now();
  /** Too slow, or already closed as interrupted: the merchant may have sent it again, so nothing more may run. */
  const overtaken = async () => Date.now() - startedAt > TURN_STOP_MS || !!(await findReply(db, ctx, conv.id, userRow.id));

  for (let round = 1; round <= MAX_ROUNDS && !stop; round++) {
    let turn: ModelTurn;
    try {
      turn = await ask(engine, ctx, `${userRow.id}:r${round}`, messages);
    } catch (e) {
      if (engine.kind !== "rules" && round === 1) {
        // The live provider failed before anything ran: answer with the built-in engine and say so.
        notice = `${engine.kind === "merchant_key" ? `Your AI provider (${engine.label}) did not answer` : "The AI assistant did not answer"}, so the built-in assistant handled this message. It understands fewer phrasings.`;
        engine = engines.rules;
        try {
          turn = await ask(engine, ctx, `${userRow.id}:r1:fallback`, messages);
        } catch (e2) {
          turn = { toolCalls: [], reply: isDomainError(e2) ? e2.message : "The assistant is not available right now. Nothing was changed. Please try again.", replyKind: "not_available" };
          c.statuses.push("failed");
        }
      } else if (round === 1) {
        turn = { toolCalls: [], reply: isDomainError(e) ? e.message : "The assistant is not available right now. Nothing was changed. Please try again.", replyKind: "not_available" };
        c.statuses.push("failed");
      } else {
        break; // tools already ran; report their real results below
      }
    }

    if (turn.remember !== undefined) c.memory = turn.remember ?? null;
    if (turn.toolCalls.length === 0) {
      modelReply = turn.reply;
      modelReplyKind = turn.replyKind;
      if (turn.suggestions) c.suggestions.push(...turn.suggestions);
      break;
    }

    const results: ToolResultForModel[] = [];
    for (const call of turn.toolCalls) {
      const skip = (why: string) => results.push({ name: call.name, status: "skipped", summary: why });
      if (stop) {
        skip("Not run: an earlier step needs the merchant first.");
        continue;
      }
      if (calls >= MAX_TOOL_CALLS) {
        skip("Not run: too many steps in one message.");
        if (!c.texts.some((t) => t.startsWith("I stopped after"))) c.texts.push(`I stopped after ${MAX_TOOL_CALLS} steps to stay safe. Send the rest as a new message.`);
        continue;
      }
      if (await overtaken()) {
        stop = true;
        skip("Not run: this message took too long.");
        c.statuses.push("failed");
        c.texts.push("I stopped here because this message took too long. Please send the rest again.");
        continue;
      }
      calls++;
      const action = registry.get(call.name);
      if (!action) {
        results.push({ name: call.name, status: "failed", summary: "There is no such tool." });
        continue;
      }
      c.firstAction ??= action.name;
      const step = (status: TurnStatus, summary: string) => {
        c.steps.push({ action: action.name, label: action.title, status });
        c.statuses.push(status);
        c.texts.push(summary);
        results.push({ name: action.name, status, summary });
      };
      const parsed = action.input.safeParse(call.input);
      if (!parsed.success) {
        const why = parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
          .join("; ");
        if (engine.kind === "rules") step("failed", "I understood what you want but not the details. Please say it again with the exact name and number.");
        else results.push({ name: action.name, status: "failed", summary: `Invalid input (${why}). Ask the merchant if a detail is missing.` });
        continue;
      }
      if (!can(ctx.role, action.permission)) {
        step("not_permitted", refusal(action));
        continue;
      }
      const idempotencyKey = `${userRow.id}:${calls}`;
      const aenv: ActionEnv = { db, ctx, activeStoreId: env.activeStoreId, now, idempotencyKey, onStoreCreated: env.onStoreCreated };
      const afterToolData = round > 1 && action.risk !== "read";
      const wantsConfirm = action.risk === "destructive" || afterToolData || (typeof action.confirm === "function" ? action.confirm(parsed.data) : action.confirm === true);

      if (wantsConfirm) {
        let card: ConfirmationCard | Exclude<ActionOutcome, { status: "done" }>;
        try {
          card = action.preview ? await action.preview(aenv, parsed.data) : genericCard(action, parsed.data as Record<string, unknown>);
        } catch (e) {
          card = errorOutcome(action, e) as Exclude<ActionOutcome, { status: "done" }>;
        }
        if ("status" in card) {
          step(card.status as TurnStatus, card.summary);
          if (card.suggestions) c.suggestions.push(...card.suggestions);
          if (card.status === "clarify") stop = true;
          continue;
        }
        const pending = await createPending(db, ctx, { conversationId: conv.id, storeId: activeStore?.id ?? null, actionName: action.name, input: parsed.data as Record<string, unknown>, card, now });
        c.pending = { id: pending.id, expiresAt: pending.expiresAt.toISOString(), card };
        c.steps.push({ action: action.name, label: action.title, status: "needs_confirmation" });
        c.statuses.push("needs_confirmation");
        c.texts.push(`${card.title} Please confirm below — nothing has changed yet.`);
        results.push({ name: action.name, status: "needs_confirmation", summary: "Waiting for the merchant to confirm. Not done." });
        stop = true;
        continue;
      }

      const outcome = await runAction(action, aenv, parsed.data);
      if (action.risk !== "read") onlyReads = false;
      // With several stores the reply says which one was changed.
      const wrote = outcome.status === "done" && action.risk !== "read" && !action.name.startsWith("store.create");
      const where = wrote && stores.length > 1 && activeStore && !(parsed.data as { store?: string }).store && !outcome.summary.includes(activeStore.name) ? ` Store: ${activeStore.name}.` : "";
      step(outcome.status, outcome.summary + where);
      if (outcome.suggestions) c.suggestions.push(...outcome.suggestions);
      if (outcome.status === "done") {
        if (outcome.cards) c.cards.push(...outcome.cards);
        results[results.length - 1]!.data = outcome.data;
        if (action.risk !== "read") {
          c.executedWrite = true;
          await audit(db, ctx, action, outcome, { idempotencyKey, conversationId: conv.id, confirmed: false, engine: engine.kind });
        }
      } else if (outcome.status === "clarify") {
        c.memory = outcome.remember ? { action: action.name, input: outcome.remember.input, missing: outcome.remember.missing } : c.memory;
        stop = true;
      }
    }

    if (engine.kind === "rules") break; // the rules engine never reads tool results
    messages.push({ role: "assistant", content: JSON.stringify(turn) }, { role: "user", content: encodeToolResults(results) });
  }

  const status = c.steps.length === 0 && !c.statuses.includes("failed") ? (modelReplyKind ?? (modelReply ? "info" : "not_available")) : composeStatus(c);
  // A model's own words are used only when nothing was changed this turn (a question, or an answer built
  // from read-only data). Every change is reported in our words from the module's result.
  const allReadsDone = c.steps.length > 0 && onlyReads && c.steps.every((s) => s.status === "done") && !c.pending;
  const reply = modelReply?.trim().slice(0, 2000);
  const finalText = c.steps.length === 0 || c.texts.length === 0 ? reply || c.texts.join(" ") || UNKNOWN_REPLY : allReadsDone && reply && engine.kind !== "rules" ? reply : c.texts.join("\n");

  const result: StoredResult = {
    steps: c.steps.length ? c.steps : undefined,
    cards: c.cards.length ? c.cards.slice(0, 6) : undefined,
    suggestions: [...new Set(c.suggestions)].slice(0, 4),
    pending: c.pending,
    notice,
  };
  const closed = await findReply(db, ctx, conv.id, userRow.id);
  if (closed) return { conversationId: conv.id, messages: [toView(userRow), toView(closed)] }; // keep the newer turn's state
  const saved = await addAssistantMessage(db, ctx, conv.id, { text: finalText, status: status as TurnStatus, toolName: c.firstAction, result, replyTo: userRow.id });
  // A newer message owns the memory: a slow turn must not wipe the question it just asked.
  if (await isLatestUserMessage(db, ctx, conv.id, userRow.id)) await saveConversationState(db, ctx, conv.id, { memory: status === "clarify" ? c.memory : null });
  return { conversationId: conv.id, messages: [toView(userRow), toView(saved)] };
}

/** Executes (or cancels) a stored confirmation. Single-use, same user + tenant + conversation, not expired. */
async function resolveConfirmation(
  db: Db,
  ctx: TenantContext,
  env: TurnEnv,
  registry: ActionRegistry,
  conversationId: string,
  pendingId: string,
  decision: "confirm" | "cancel",
  now: Date,
  replyTo: string | null,
): Promise<AssistantTurnResponse> {
  const out: AssistantMessageView[] = [];
  const say = async (text: string, status: TurnStatus, extra: Partial<StoredResult> = {}, toolName: string | null = null) => {
    if (!replyTo) {
      const { row } = await addUserMessage(db, ctx, conversationId, decision === "confirm" ? "Confirm" : "Cancel", null);
      out.push(toView(row));
      replyTo = row.id;
    }
    const saved = await addAssistantMessage(db, ctx, conversationId, { text, status, toolName, result: { ...extra }, replyTo });
    out.push(toView(saved));
    return { conversationId, messages: out };
  };

  if (decision === "cancel") {
    const ok = await cancelPending(db, ctx, pendingId, conversationId, now);
    if (!ok && (await pendingState(db, ctx, pendingId, now)) === null) throw new DomainError("not_found", "That confirmation was not found.");
    return say(ok ? "Cancelled. Nothing was changed." : "That request was already closed. Nothing was changed.", "cancelled");
  }

  const pending = await claimPending(db, ctx, pendingId, conversationId, now);
  if (!pending) {
    const state = await pendingState(db, ctx, pendingId, now);
    if (state === null) throw new DomainError("not_found", "That confirmation was not found.");
    const why =
      state === "expired"
        ? "That confirmation has expired (they last 10 minutes), so nothing was changed. Ask me again if you still want it."
        : state === "executed"
          ? "That was already confirmed and done once. I did not run it again."
          : "That confirmation is no longer open, so nothing was changed. Ask me again if you still want it.";
    return say(why, "failed");
  }

  const action = registry.get(pending.actionName);
  const parsed = action?.input.safeParse(pending.input);
  let outcome: StepOutcome;
  if (!action || !parsed?.success) outcome = { status: "failed", summary: "That request can no longer be run. Nothing was changed. Please ask again." };
  else if (!can(ctx.role, action.permission)) outcome = { status: "not_permitted", summary: refusal(action) };
  else {
    const idempotencyKey = `pending:${pending.id}`;
    outcome = await runAction(action, { db, ctx, activeStoreId: pending.storeId ?? env.activeStoreId, now, idempotencyKey, onStoreCreated: env.onStoreCreated }, parsed.data);
    if (outcome.status === "done") {
      // The change has already happened. A failing log write must not turn it into a 500 "nothing changed"
      // and leave the confirmation stuck in "executing": say so plainly and still close the confirmation.
      try {
        await audit(db, ctx, action, outcome, { idempotencyKey, conversationId, confirmed: true, engine: "confirmation" });
      } catch {
        outcome = { ...outcome, summary: `${outcome.summary} (The change is done, but the activity log entry could not be saved.)` };
      }
    }
  }
  try {
    if (outcome.status === "not_permitted") await reopenPending(db, ctx, pending.id);
    else await finishPending(db, ctx, pending.id, outcome.status === "done" ? "executed" : "failed");
    await saveConversationState(db, ctx, conversationId, { memory: null });
  } catch {
    // Closing bookkeeping failed; the outcome above is still the truth and is what the merchant must see.
  }
  return say(
    outcome.summary,
    outcome.status as TurnStatus,
    {
      steps: action ? [{ action: action.name, label: action.title, status: outcome.status as TurnStatus }] : undefined,
      cards: outcome.status === "done" ? outcome.cards : undefined,
      suggestions: outcome.suggestions,
    },
    action?.name ?? null,
  );
}

/** Prompt chips that fit where the store is right now. Cheap reads; a missing permission just means fewer chips. */
export async function suggestionsFor(db: Db, ctx: TenantContext, activeStoreId: string | null): Promise<string[]> {
  try {
    const stores = await listStores(db, ctx);
    if (stores.length === 0) return ["Create my store", "What can you do?"];
    const store = stores.find((s) => s.id === activeStoreId) ?? stores[0]!;
    if (store.mode !== "native") return ["What can you do?", "Open events", "List my stores"];
    const out: string[] = [];
    if (can(ctx.role, "catalogue.read")) {
      const { total } = await listProducts(db, ctx, store.id, { limit: 1 });
      if (total === 0) out.push("Add my first product");
    }
    if (store.status !== "active") out.push("Is my store ready to publish?");
    out.push("How many orders today?", "Show low stock", "Change my brand colour to maroon", "Add a product");
    return [...new Set(out)].slice(0, 5);
  } catch {
    return ["What can you do?"];
  }
}

export async function getHistory(db: Db, ctx: TenantContext, activeStoreId: string | null, env?: Record<string, string | undefined>): Promise<AssistantHistoryResponse> {
  authorize(ctx, "assistant.use");
  const h = await loadHistory(db, ctx);
  return { ...h, suggestions: await suggestionsFor(db, ctx, activeStoreId), engine: await describeEngine(db, ctx, env) };
}
