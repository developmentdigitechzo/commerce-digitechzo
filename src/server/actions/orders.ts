"use server";

/** Merchant order actions. Thin: resolve the session context, call the module (it authorizes and scopes by tenant). */
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { PICKUP_STATUS_TEXT, isPickup } from "@/lib/pickup-words";
import { parseMajorToMinor } from "@/lib/money";
import { confirmShippingTaxReview } from "@/server/modules/commerce-review";
import { advanceOrderStatus, cancelOrder, markCashCollected, recordRefund } from "@/server/modules/orders";
import { DomainError } from "@/server/modules/errors";
import { getStore } from "@/server/modules/stores";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { formValues, toFormState, type FormState } from "./result";

const NEXT_STATUS = ["confirmed", "packed", "shipped", "delivered"] as const;

function refresh(storeId: string, orderId?: string) {
  revalidatePath(`/app/stores/${storeId}/orders`);
  if (orderId) revalidatePath(`/app/stores/${storeId}/orders/${orderId}`);
}

export async function advanceOrderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "to"]);
  try {
    const to = NEXT_STATUS.find((s) => s === values.to);
    if (!to) throw new DomainError("validation", "Choose a valid next step.");
    const { ctx } = await requireContext();
    const order = await advanceOrderStatus(await getDb(), ctx, values.storeId!, values.orderId!, to);
    refresh(values.storeId!, values.orderId);
    return { ok: true, message: `Order marked as ${(isPickup(order) ? PICKUP_STATUS_TEXT[to]?.toLowerCase() : undefined) ?? to}.` };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function cancelOrderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "reason"]);
  try {
    const { ctx } = await requireContext();
    await cancelOrder(await getDb(), ctx, values.storeId!, values.orderId!, { reason: values.reason });
    refresh(values.storeId!, values.orderId);
    return { ok: true, message: "Order cancelled. Its items were returned to stock." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function markCashCollectedAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId"]);
  try {
    const { ctx } = await requireContext();
    await markCashCollected(await getDb(), ctx, values.storeId!, values.orderId!);
    refresh(values.storeId!, values.orderId);
    return { ok: true, message: "Cash recorded as collected." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function recordRefundAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId"]);
  try {
    const { ctx } = await requireContext();
    await recordRefund(await getDb(), ctx, values.storeId!, values.orderId!);
    refresh(values.storeId!, values.orderId);
    return { ok: true, message: "Refund recorded. DigiTechzo does not move money: pay the refund yourself." };
  } catch (e) {
    return toFormState(e, values);
  }
}

/** Shipping, tax and payment methods. Amounts are typed in major units and converted without floats. */
export async function saveCommerceSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "shippingFlat", "freeShippingOver", "taxPercent", "taxInclusive", "codEnabled", "onlinePaymentEnabled", "unpaidExpiryMinutes", "reviewed"]);
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const storeId = values.storeId!;
    const store = await getStore(db, ctx, storeId);
    const currency = store.currency ?? "INR";
    const fieldErrors: Record<string, string> = {};

    const shipping = parseMajorToMinor(values.shippingFlat!.trim() || "0", currency);
    if (shipping === null) fieldErrors.shippingFlat = "Enter an amount like 49 or 49.50.";
    let freeOver: number | null = null;
    if (values.freeShippingOver!.trim()) {
      freeOver = parseMajorToMinor(values.freeShippingOver!, currency);
      if (freeOver === null || freeOver < 1) fieldErrors.freeShippingOver = "Enter an amount above zero, or leave empty for no free-shipping threshold.";
    }
    const pct = values.taxPercent!.trim() || "0";
    let taxRateBp = 0;
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(pct) || Number(pct) > 100) fieldErrors.taxPercent = "Enter a percentage from 0 to 100, for example 18 or 12.5.";
    else taxRateBp = Math.round(Number(pct) * 100);
    // Optional: blank = use the platform default window.
    let expiryMinutes: number | null = null;
    const expiryRaw = (values.unpaidExpiryMinutes ?? "").trim();
    if (expiryRaw) {
      if (!/^\d{1,5}$/.test(expiryRaw) || Number(expiryRaw) < 5 || Number(expiryRaw) > 10080) {
        fieldErrors.unpaidExpiryMinutes = "Enter whole minutes from 5 to 10080 (7 days), or leave empty for the default.";
      } else expiryMinutes = Number(expiryRaw);
    }
    if (Object.keys(fieldErrors).length > 0) return { ok: false, message: "Please correct the highlighted fields.", fieldErrors, values };

    await updateCommerceSettings(db, ctx, storeId, {
      shippingFlatMinor: shipping!,
      freeShippingOverMinor: freeOver,
      taxRateBp,
      taxInclusive: values.taxInclusive === "on",
      codEnabled: values.codEnabled === "on",
      onlinePaymentEnabled: values.onlinePaymentEnabled === "on",
      unpaidOrderExpiryMinutes: expiryMinutes,
    });
    let message = "Checkout settings saved.";
    if (values.reviewed === "on") {
      await confirmShippingTaxReview(db, ctx, storeId);
      message = "Checkout settings saved. Shipping and tax marked as reviewed.";
    }
    revalidatePath(`/app/stores/${storeId}`);
    revalidatePath(`/app/stores/${storeId}/settings`);
    return { ok: true, message, values };
  } catch (e) {
    return toFormState(e, values);
  }
}
