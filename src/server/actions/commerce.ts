"use server";

/**
 * Merchant actions for discounts, delivery zones, tax, invoices settings, returns, tracking, notes, tags
 * and staff-entered orders. Thin: resolve the session context, convert form text to typed values (amounts
 * are typed in major units and converted without floats), call the module. Every module function
 * authorizes and scopes by tenant; nothing here trusts an id from the browser beyond passing it on.
 */
import { isPickup } from "@/lib/pickup-words";
import { MAX_LINE_QUANTITY } from "@/server/modules/order-limits";
import { CartNotOrderableError } from "@/server/modules/order-quote";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseMajorToMinor } from "@/lib/money";
import { indiaStateName } from "@/lib/india-states";
import { zonedLocalToUtc } from "@/lib/zoned-time";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { createDiscount, setDiscountEnabled, updateDiscount, type DiscountInput } from "@/server/modules/discounts";
import { DomainError } from "@/server/modules/errors";
import { addOrderNote, setOrderTags } from "@/server/modules/order-notes";
import { completeExchange, decideReturn, receiveReturn, refundReturn } from "@/server/modules/order-returns";
import { updateCommerceSettings } from "@/server/modules/order-settings";
import { advanceOrderStatus, createManualOrder, recordPartialRefund, updateTracking } from "@/server/modules/orders";
import {
  createShippingRate,
  createShippingZone,
  deleteShippingRate,
  deleteShippingZone,
  updateShippingRate,
  updateShippingZone,
  type ShippingRateInput,
  type ShippingZoneInput,
} from "@/server/modules/shipping";
import { getStore } from "@/server/modules/stores";
import { deleteTaxRate, saveTaxRate } from "@/server/modules/tax";
import { formValues, toFormState, type FormState } from "./result";

type Errors = Record<string, string>;
const invalid = (fieldErrors: Errors, values: Record<string, string>): FormState => ({ ok: false, message: "Please correct the highlighted fields.", fieldErrors, values });

async function storeContext(storeId: string) {
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId);
  return { ctx, db, store, currency: store.currency ?? "INR", timezone: store.timezone ?? "UTC" };
}

function amount(raw: string, currency: string, errors: Errors, key: string, opts: { blank?: "zero" | "null" } = {}): number | null {
  const t = raw.trim();
  if (!t) {
    if (opts.blank === "null") return null;
    if (opts.blank === "zero") return 0;
    errors[key] = "Enter an amount.";
    return null;
  }
  const v = parseMajorToMinor(t, currency);
  if (v === null) errors[key] = "Enter an amount like 49 or 49.50.";
  return v;
}

function percentBp(raw: string, errors: Errors, key: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) > 100) {
    errors[key] = "Enter a percentage from 0 to 100, for example 18 or 12.5.";
    return null;
  }
  return Math.round(Number(t) * 100);
}

function count(raw: string, errors: Errors, key: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (!/^\d{1,7}$/.test(t) || Number(t) < 1) {
    errors[key] = "Enter a whole number above zero, or leave empty for no limit.";
    return null;
  }
  return Number(t);
}

/* ------------------------------------------------------------ discounts */

export async function saveDiscountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "discountId", "code", "type", "value", "minOrder", "startsAt", "endsAt", "usageLimit", "perCustomerLimit", "appliesTo", "enabled"]);
  const targets = fd.getAll("targetIds").filter((v): v is string => typeof v === "string" && v !== "");
  let createdId: string | null = null;
  try {
    const { ctx, db, currency, timezone } = await storeContext(values.storeId!);
    const errors: Errors = {};
    const type = values.type === "fixed" ? "fixed" : "percentage";
    const value = type === "fixed" ? amount(values.value!, currency, errors, "value") : percentBp(values.value!, errors, "value");
    if (value !== null && value < 1 && !errors.value) errors.value = "Must be above zero.";
    const minOrder = amount(values.minOrder!, currency, errors, "minOrderMinor", { blank: "zero" });
    const when = (raw: string, key: string): Date | null => {
      if (!raw.trim()) return null;
      const d = zonedLocalToUtc(raw, timezone);
      if (!d) errors[key] = "Enter a valid date and time.";
      return d;
    };
    const startsAt = when(values.startsAt!, "startsAt");
    const endsAt = when(values.endsAt!, "endsAt");
    const usageLimit = count(values.usageLimit!, errors, "usageLimit");
    const perCustomerLimit = count(values.perCustomerLimit!, errors, "perCustomerLimit");
    if (Object.keys(errors).length > 0) return invalid(errors, values);
    const appliesTo = values.appliesTo === "products" || values.appliesTo === "categories" ? values.appliesTo : "all";
    const input: DiscountInput = {
      code: values.code!,
      type,
      value: value!,
      minOrderMinor: minOrder ?? 0,
      startsAt,
      endsAt,
      usageLimit,
      perCustomerLimit,
      appliesTo,
      targetIds: appliesTo === "all" ? [] : targets,
      enabled: values.enabled === "on",
    };
    if (values.discountId) await updateDiscount(db, ctx, values.storeId!, values.discountId, input);
    else createdId = (await createDiscount(db, ctx, values.storeId!, input)).id;
    revalidatePath(`/app/stores/${values.storeId}/discounts`);
  } catch (e) {
    return toFormState(e, values);
  }
  if (createdId) redirect(`/app/stores/${values.storeId}/discounts/${createdId}?saved=1`);
  return { ok: true, message: "Discount saved.", values };
}

export async function toggleDiscountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "discountId", "enabled"]);
  try {
    const { ctx } = await requireContext();
    const on = values.enabled === "true";
    await setDiscountEnabled(await getDb(), ctx, values.storeId!, values.discountId!, on);
    revalidatePath(`/app/stores/${values.storeId}/discounts`);
    return { ok: true, message: on ? "Code turned on." : "Code turned off. It can no longer be used at checkout." };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* -------------------------------------------------------------- shipping */

const splitList = (raw: string) => raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);

export async function saveShippingZoneAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "zoneId", "name", "postalPrefixes", "enabled"]);
  try {
    const { ctx } = await requireContext();
    const input: ShippingZoneInput = {
      name: values.name!,
      countries: fd.getAll("countries").filter((v): v is string => typeof v === "string" && v !== ""),
      states: fd.getAll("states").filter((v): v is string => typeof v === "string" && v !== ""),
      postalPrefixes: splitList(values.postalPrefixes!),
      enabled: values.enabled === "on",
    };
    const db = await getDb();
    if (values.zoneId) await updateShippingZone(db, ctx, values.storeId!, values.zoneId, input);
    else await createShippingZone(db, ctx, values.storeId!, input);
    revalidatePath(`/app/stores/${values.storeId}/shipping`);
    return { ok: true, message: values.zoneId ? "Zone saved." : "Zone added. Add at least one rate so checkout can offer delivery there." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function deleteShippingZoneAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "zoneId"]);
  try {
    const { ctx } = await requireContext();
    await deleteShippingZone(await getDb(), ctx, values.storeId!, values.zoneId!);
    revalidatePath(`/app/stores/${values.storeId}/shipping`);
    return { ok: true, message: "Zone deleted with its rates." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function saveShippingRateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "zoneId", "rateId", "name", "type", "price", "freeOver", "tiers", "codFee", "etaText", "enabled"]);
  try {
    const { ctx, db, currency } = await storeContext(values.storeId!);
    const errors: Errors = {};
    const type = values.type === "weight" ? "weight" : "flat";
    const price = type === "flat" ? amount(values.price!, currency, errors, "priceMinor", { blank: "zero" }) : 0;
    const freeOver = type === "flat" ? amount(values.freeOver!, currency, errors, "freeOverMinor", { blank: "null" }) : null;
    const codFee = amount(values.codFee!, currency, errors, "codFeeMinor", { blank: "zero" });
    const tiers: { uptoGrams: number; priceMinor: number }[] = [];
    if (type === "weight") {
      for (const line of values.tiers!.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
        const m = /^(\d{1,7})\s*(?:g|grams)?\s*[=:,\s]\s*(\d+(?:\.\d+)?)$/i.exec(line);
        const p = m ? parseMajorToMinor(m[2]!, currency) : null;
        if (!m || p === null) {
          errors.weightTiers = `Could not read "${line.slice(0, 30)}". Write one tier per line: weight in grams, a space, then the price. Example: 500 49`;
          break;
        }
        tiers.push({ uptoGrams: Number(m[1]), priceMinor: p });
      }
    }
    if (Object.keys(errors).length > 0) return invalid(errors, values);
    const input: ShippingRateInput = { name: values.name!, type, priceMinor: price ?? 0, freeOverMinor: freeOver, weightTiers: tiers, codFeeMinor: codFee ?? 0, etaText: values.etaText!, enabled: values.enabled === "on" };
    if (values.rateId) await updateShippingRate(db, ctx, values.storeId!, values.rateId, input);
    else await createShippingRate(db, ctx, values.storeId!, values.zoneId!, input);
    revalidatePath(`/app/stores/${values.storeId}/shipping`);
    return { ok: true, message: "Rate saved." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function deleteShippingRateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "rateId"]);
  try {
    const { ctx } = await requireContext();
    await deleteShippingRate(await getDb(), ctx, values.storeId!, values.rateId!);
    revalidatePath(`/app/stores/${values.storeId}/shipping`);
    return { ok: true, message: "Rate deleted." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function savePickupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "pickupEnabled", "pickupInstructions"]);
  try {
    const { ctx } = await requireContext();
    await updateCommerceSettings(await getDb(), ctx, values.storeId!, { pickupEnabled: values.pickupEnabled === "on", pickupInstructions: values.pickupInstructions! });
    revalidatePath(`/app/stores/${values.storeId}/shipping`);
    return { ok: true, message: "Store pickup saved.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* ------------------------------------------------------------------- tax */

export async function saveTaxSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "taxMode", "originState", "taxPercent", "taxInclusive", "shippingTaxable", "sellerLegalName", "sellerAddress", "sellerTaxId", "sellerTaxIdLabel", "returnWindowDays"]);
  try {
    const { ctx } = await requireContext();
    const errors: Errors = {};
    const taxRateBp = percentBp(values.taxPercent!.trim() || "0", errors, "taxPercent");
    let returnWindowDays: number | null = null;
    const rw = values.returnWindowDays!.trim();
    if (rw) {
      if (!/^\d{1,3}$/.test(rw) || Number(rw) < 1 || Number(rw) > 365) errors.returnWindowDays = "Enter whole days from 1 to 365, or leave empty to not take return requests online.";
      else returnWindowDays = Number(rw);
    }
    if (Object.keys(errors).length > 0) return invalid(errors, values);
    await updateCommerceSettings(await getDb(), ctx, values.storeId!, {
      taxMode: values.taxMode === "gst_india" ? "gst_india" : "simple",
      originState: values.originState ? values.originState : null,
      taxRateBp: taxRateBp!,
      taxInclusive: values.taxInclusive === "on",
      shippingTaxable: values.shippingTaxable === "on",
      sellerLegalName: values.sellerLegalName!,
      sellerAddress: values.sellerAddress!,
      sellerTaxId: values.sellerTaxId!,
      sellerTaxIdLabel: values.sellerTaxIdLabel!,
      returnWindowDays,
    });
    revalidatePath(`/app/stores/${values.storeId}/tax`);
    revalidatePath(`/app/stores/${values.storeId}/settings`);
    return { ok: true, message: "Tax, invoice and returns settings saved. Orders already placed keep the tax they were charged.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function saveTaxRateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "country", "region", "label", "ratePercent"]);
  try {
    const { ctx } = await requireContext();
    const errors: Errors = {};
    const rateBp = percentBp(values.ratePercent!, errors, "rateBp");
    if (Object.keys(errors).length > 0) return invalid(errors, values);
    await saveTaxRate(await getDb(), ctx, values.storeId!, { country: values.country!, region: values.region!, label: values.label!, rateBp: rateBp! });
    revalidatePath(`/app/stores/${values.storeId}/tax`);
    return { ok: true, message: "Tax rate saved." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function deleteTaxRateAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "rateId"]);
  try {
    const { ctx } = await requireContext();
    await deleteTaxRate(await getDb(), ctx, values.storeId!, values.rateId!);
    revalidatePath(`/app/stores/${values.storeId}/tax`);
    return { ok: true, message: "Tax rate deleted." };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* --------------------------------------------------- fulfilment and money */

function refreshOrder(storeId: string, orderId: string) {
  revalidatePath(`/app/stores/${storeId}/orders`);
  revalidatePath(`/app/stores/${storeId}/orders/${orderId}`);
  revalidatePath(`/app/stores/${storeId}/returns`);
}

/** Marks the order shipped with optional carrier and tracking. The invoice number is issued in the same step. */
export async function shipOrderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "carrier", "trackingNumber", "trackingUrl"]);
  try {
    const { ctx } = await requireContext();
    const o = await advanceOrderStatus(await getDb(), ctx, values.storeId!, values.orderId!, "shipped", { carrier: values.carrier, trackingNumber: values.trackingNumber, trackingUrl: values.trackingUrl });
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: `Order marked as ${isPickup(o) ? "ready to collect" : "shipped"}. Invoice number ${o.invoiceNumber ?? ""} was issued.` };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function updateTrackingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "carrier", "trackingNumber", "trackingUrl"]);
  try {
    const { ctx } = await requireContext();
    await updateTracking(await getDb(), ctx, values.storeId!, values.orderId!, { carrier: values.carrier, trackingNumber: values.trackingNumber, trackingUrl: values.trackingUrl });
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Tracking details saved. The customer sees them on the order page." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function partialRefundAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "amount", "note", "idempotencyKey"]);
  try {
    const { ctx, db, currency } = await storeContext(values.storeId!);
    const errors: Errors = {};
    const amountMinor = amount(values.amount!, currency, errors, "amount");
    if (Object.keys(errors).length > 0) return invalid(errors, values);
    await recordPartialRefund(db, ctx, values.storeId!, values.orderId!, { amountMinor: amountMinor!, note: values.note, idempotencyKey: values.idempotencyKey! });
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Refund recorded. DigiTechzo did not move any money: send the refund to the customer yourself." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function addOrderNoteAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "body"]);
  try {
    const { ctx } = await requireContext();
    await addOrderNote(await getDb(), ctx, values.storeId!, values.orderId!, { body: values.body! });
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Note added. Only your team can see it." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function setOrderTagsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "tags"]);
  try {
    const { ctx } = await requireContext();
    await setOrderTags(await getDb(), ctx, values.storeId!, values.orderId!, values.tags!.split(",").map((t) => t.trim()).filter(Boolean));
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Tags saved.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* ---------------------------------------------------------------- returns */

export async function decideReturnAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "returnId", "decision", "note"]);
  try {
    const { ctx } = await requireContext();
    const decision = values.decision === "approved" ? "approved" : values.decision === "rejected" ? "rejected" : null;
    if (!decision) throw new DomainError("validation", "Choose approve or reject.");
    await decideReturn(await getDb(), ctx, values.storeId!, values.returnId!, decision, values.note);
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: decision === "approved" ? "Return approved. Nothing is refunded until you record the refund." : "Return rejected. The customer sees your reason." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function receiveReturnAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "returnId"]);
  try {
    const { ctx } = await requireContext();
    const decisions: { returnItemId: string; action: "restock" | "write_off" }[] = [];
    for (const [k, v] of fd.entries()) {
      if (!k.startsWith("item-") || typeof v !== "string") continue;
      if (v !== "restock" && v !== "write_off") throw new DomainError("validation", "Choose restock or write off for every item.");
      decisions.push({ returnItemId: k.slice(5), action: v });
    }
    await receiveReturn(await getDb(), ctx, values.storeId!, values.returnId!, decisions);
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Items marked as received. Stock was updated for the items you restocked." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function refundReturnAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "returnId"]);
  try {
    const { ctx } = await requireContext();
    await refundReturn(await getDb(), ctx, values.storeId!, values.returnId!);
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Refund recorded for this return. DigiTechzo did not move any money: send the refund to the customer yourself." };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function completeExchangeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "orderId", "returnId", "note"]);
  try {
    const { ctx } = await requireContext();
    await completeExchange(await getDb(), ctx, values.storeId!, values.returnId!, values.note);
    refreshOrder(values.storeId!, values.orderId!);
    return { ok: true, message: "Exchange marked as completed." };
  } catch (e) {
    return toFormState(e, values);
  }
}

/* ----------------------------------------------------------- manual order */

export async function createManualOrderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const keys = ["storeId", "idempotencyKey", "name", "email", "phone", "line1", "line2", "city", "state", "stateCode", "postalCode", "country", "couponCode", "shippingOptionId"];
  for (let i = 0; i < 8; i++) keys.push(`variant-${i}`, `qty-${i}`);
  const values = formValues(fd, keys);
  let orderId: string;
  try {
    const { ctx } = await requireContext();
    const lines: { variantId: string; quantity: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const variantId = values[`variant-${i}`]!;
      if (!variantId) continue;
      const q = Number(values[`qty-${i}`] || "1");
      if (!Number.isInteger(q) || q < 1) return invalid({ [`qty-${i}`]: "Enter a whole quantity of at least 1." }, values);
      if (q > MAX_LINE_QUANTITY) return invalid({ [`qty-${i}`]: `At most ${MAX_LINE_QUANTITY} of one item per order.` }, values);
      lines.push({ variantId, quantity: q });
    }
    if (lines.length === 0) return { ok: false, message: "Choose at least one item.", values };
    const country = values.country!;
    const placed = await createManualOrder(await getDb(), ctx, values.storeId!, {
      idempotencyKey: values.idempotencyKey!,
      lines,
      customer: { name: values.name!, email: values.email, phone: values.phone, marketingConsent: false },
      ...(values.shippingOptionId === "pickup" ? {} : { shippingAddress: {
        line1: values.line1!,
        line2: values.line2,
        city: values.city!,
        state: country === "IN" && values.stateCode ? (indiaStateName(values.stateCode) ?? undefined) : values.state,
        stateCode: country === "IN" ? values.stateCode : undefined,
        postalCode: values.postalCode!,
        country,
      } }),
      couponCode: values.couponCode,
      shippingOptionId: values.shippingOptionId,
    });
    orderId = placed.order.id;
    revalidatePath(`/app/stores/${values.storeId}/orders`);
  } catch (e) {
    const rowOf = (variantId: string) => Array.from({ length: 8 }, (_, i) => i).find((i) => values[`variant-${i}`] === variantId) ?? 0;
    if (e instanceof CartNotOrderableError) {
      // Say which item stops the order, at its row.
      if (values.shippingOptionId === "pickup" && e.quote.shipping.selectedId !== "pickup") return { ok: false, message: e.message, values };
      const bad = e.quote.lines.filter((l) => l.problem);
      if (bad.length > 0) return { ok: false, message: "Some items cannot be ordered in this quantity. Nothing was created.", fieldErrors: Object.fromEntries(bad.map((l) => [`qty-${rowOf(l.variantId)}`, `${l.productName ?? "This item"}: ${l.problem!.message}`])), values };
    }
    const state = toFormState(e, values);
    const total = Object.keys(state.fieldErrors ?? {}).find((k) => /^lines\.[0-9a-f-]{36}$/.test(k));
    return total ? invalid({ [`qty-${rowOf(total.slice(6))}`]: `At most ${MAX_LINE_QUANTITY} of one item per order.` }, values) : state;
  }
  redirect(`/app/stores/${values.storeId}/orders/${orderId}`);
}
