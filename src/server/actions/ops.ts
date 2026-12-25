"use server";

/**
 * Server actions for counter billing, stock audit and day closing. Thin: resolve the session context, convert
 * typed text to values (money is typed in major units and converted without floats), call the module. The
 * modules authorize and scope by tenant; the browser only supplies ids, quantities and text.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseMajorToMinor } from "@/lib/money";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createCounterSale, quoteCounterBill, searchCounterItems, voidCounterSale, type CounterItem } from "@/server/modules/counter";
import { closeDay, reopenDay } from "@/server/modules/day-close";
import { DomainError } from "@/server/modules/errors";
import { merchantNativeStore } from "@/server/modules/order-core";
import { applyStockAudit, cancelStockAudit, createStockAudit, reopenCounting, reviewStockAudit, saveCounts, startCounting } from "@/server/modules/stock-audit";
import { formValues, toFormState, type FormState } from "./result";

const base = (storeId: string) => `/app/stores/${storeId}`;

/* ------------------------------------------------------------------ counter */

export async function counterSearchAction(storeId: string, query: string): Promise<{ items: CounterItem[]; error?: string }> {
  try {
    const { ctx } = await requireContext();
    return { items: await searchCounterItems(await getDb(), ctx, storeId, String(query ?? "").slice(0, 80)) };
  } catch (e) {
    return { items: [], error: e instanceof DomainError ? e.message : "Search failed. Try again." };
  }
}

export interface CounterQuoteView {
  ok: boolean;
  error?: string;
  currency?: string;
  subtotalMinor?: number;
  discountMinor?: number;
  taxMinor?: number;
  taxInclusive?: boolean;
  totalMinor?: number;
  coupon?: string | null;
  couponError?: string | null;
  orderable?: boolean;
  taxLines?: { label: string; amountMinor: number }[];
  lines?: { variantId: string; name: string | null; sku: string | null; quantity: number; unitPriceMinor: number | null; lineTotalMinor: number | null; problem: string | null }[];
}

export async function counterQuoteAction(storeId: string, lines: { variantId: string; quantity: number }[], couponCode: string): Promise<CounterQuoteView> {
  try {
    const { ctx } = await requireContext();
    const q = await quoteCounterBill(await getDb(), ctx, storeId, { lines, couponCode: couponCode.trim() || null });
    return {
      ok: true,
      currency: q.currency,
      subtotalMinor: q.subtotalMinor,
      discountMinor: q.discountMinor,
      taxMinor: q.taxMinor,
      taxInclusive: q.taxInclusive,
      totalMinor: q.totalMinor,
      coupon: q.coupon?.code ?? null,
      couponError: q.couponError,
      orderable: q.orderable,
      taxLines: q.taxLines.map((t) => ({ label: t.label, amountMinor: t.amountMinor })),
      lines: q.lines.map((l) => ({ variantId: l.variantId, name: l.productName, sku: l.variantSku, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, lineTotalMinor: l.lineTotalMinor, problem: l.problem?.message ?? null })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof DomainError ? e.message : "Could not price the bill. Try again." };
  }
}

export async function completeBillAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "billKey", "lines", "couponCode", "customerName", "customerPhone", "tender", "tendered", "expectedTotal"]);
  let orderId: string;
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const store = await merchantNativeStore(db, ctx, values.storeId!);
    const currency = store.currency ?? "INR";
    let lines: { variantId: string; quantity: number }[];
    try {
      const parsed = JSON.parse(values.lines || "[]") as unknown;
      lines = Array.isArray(parsed) ? parsed.map((l: { variantId?: unknown; quantity?: unknown }) => ({ variantId: String(l.variantId), quantity: Number(l.quantity) })) : [];
    } catch {
      lines = [];
    }
    if (lines.length === 0) return { ok: false, message: "Add at least one item to the bill.", values };
    let tenderedMinor: number | undefined;
    if (values.tender === "cash" && values.tendered!.trim() !== "") {
      const m = parseMajorToMinor(values.tendered!, currency);
      if (m === null) return { ok: false, message: "Enter the cash received as a number.", fieldErrors: { tendered: "Enter an amount like 500 or 499.50." }, values };
      tenderedMinor = m;
    }
    const expectedTotalMinor = values.expectedTotal!.trim() !== "" && /^\d+$/.test(values.expectedTotal!) ? Number(values.expectedTotal) : undefined;
    const r = await createCounterSale(db, ctx, values.storeId!, {
      billKey: values.billKey!,
      lines,
      couponCode: values.couponCode,
      customerName: values.customerName,
      customerPhone: values.customerPhone,
      tender: values.tender as "cash" | "card" | "upi",
      tenderedMinor,
      expectedTotalMinor,
    });
    orderId = r.order.id;
    revalidatePath(`${base(values.storeId!)}/orders`);
    revalidatePath(`${base(values.storeId!)}/counter`);
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(`${base(values.storeId!)}/counter/bills/${orderId}`);
}

export async function voidBillAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "reason"]);
  try {
    const { ctx } = await requireContext();
    await voidCounterSale(await getDb(), ctx, values.storeId!, values.orderId!, values.reason!);
    revalidatePath(`${base(values.storeId!)}/counter`);
    revalidatePath(`${base(values.storeId!)}/counter/bills/${values.orderId}`);
    return { ok: true, message: "Bill voided. The items went back to stock and the refund is recorded: hand the money back to the customer." };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* -------------------------------------------------------------- stock audit */

export async function createAuditAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "title"]);
  let id: string;
  try {
    const { ctx } = await requireContext();
    id = (await createStockAudit(await getDb(), ctx, values.storeId!, values.title)).id;
    revalidatePath(`${base(values.storeId!)}/stock-audit`);
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(`${base(values.storeId!)}/stock-audit/${id}`);
}

type AuditStep = "start" | "review" | "recount" | "apply" | "cancel";

export async function auditStepAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "auditId", "step"]);
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const step = values.step as AuditStep;
    if (step === "start") await startCounting(db, ctx, values.storeId!, values.auditId!);
    else if (step === "review") await reviewStockAudit(db, ctx, values.storeId!, values.auditId!);
    else if (step === "recount") await reopenCounting(db, ctx, values.storeId!, values.auditId!);
    else if (step === "apply") await applyStockAudit(db, ctx, values.storeId!, values.auditId!);
    else if (step === "cancel") await cancelStockAudit(db, ctx, values.storeId!, values.auditId!);
    else return { ok: false, message: "Unknown step.", values };
    revalidatePath(`${base(values.storeId!)}/stock-audit`);
    revalidatePath(`${base(values.storeId!)}/stock-audit/${values.auditId}`);
    return {
      ok: true,
      message:
        step === "apply" ? "Stock updated from the count. Each change is in the stock history with the reason Stock audit." : step === "review" ? "Counts reviewed. Check the differences below, then apply." : step === "cancel" ? "Stock audit cancelled. No stock was changed." : step === "recount" ? "Back to counting." : "Counting started.",
    };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function saveCountsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const storeId = String(fd.get("storeId") ?? "");
  const auditId = String(fd.get("auditId") ?? "");
  try {
    const { ctx } = await requireContext();
    const counts: { variantId: string; countedQty: number | null }[] = [];
    const errors: Record<string, string> = {};
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("count-") || typeof v !== "string") continue;
      const variantId = k.slice(6);
      const text = v.trim();
      if (text === "") {
        // Cleared boxes are only sent when the line had a saved count (data-had); untouched blanks stay uncounted.
        if (fd.get(`had-${variantId}`) === "1") counts.push({ variantId, countedQty: null });
        continue;
      }
      if (!/^\d{1,7}$/.test(text)) {
        errors[k] = "Whole number, 0 or more.";
        continue;
      }
      counts.push({ variantId, countedQty: Number(text) });
    }
    if (Object.keys(errors).length > 0) return { ok: false, message: "Some counts are not whole numbers. Fix the highlighted boxes.", fieldErrors: errors };
    if (counts.length === 0) return { ok: false, message: "Enter at least one count first." };
    const r = await saveCounts(await getDb(), ctx, storeId, auditId, counts);
    revalidatePath(`${base(storeId)}/stock-audit/${auditId}`);
    return { ok: true, message: `Saved ${r.saved} count${r.saved === 1 ? "" : "s"}.` };
  } catch (e) {
    return toFormState(e);
  }
}

/* -------------------------------------------------------------- day closing */

export async function closeDayAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "date", "countedCash", "note"]);
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const store = await merchantNativeStore(db, ctx, values.storeId!);
    const minor = parseMajorToMinor(values.countedCash!, store.currency ?? "INR");
    if (minor === null) return { ok: false, message: "Enter the cash you counted as a number.", fieldErrors: { countedCash: "Enter an amount like 12500 or 12500.50." }, values };
    await closeDay(db, ctx, values.storeId!, { date: values.date!, countedCashMinor: minor, note: values.note });
    revalidatePath(`${base(values.storeId!)}/day-close`);
    return { ok: true, message: `${values.date} is closed. The totals are saved and cannot be edited; only the owner can reopen the day.` };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function reopenDayAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "date", "reason"]);
  try {
    const { ctx } = await requireContext();
    await reopenDay(await getDb(), ctx, values.storeId!, values.date!, values.reason!);
    revalidatePath(`${base(values.storeId!)}/day-close`);
    return { ok: true, message: `${values.date} is reopened. Close it again once the numbers are right.` };
  } catch (e) {
    return toFormState(e, values);
  }
}
