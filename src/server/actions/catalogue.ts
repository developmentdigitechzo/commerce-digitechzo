"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { requireContext } from "@/server/auth/session";
import { getStore } from "@/server/modules/stores";
import {
  adjustStock,
  archiveProduct,
  archiveVariant,
  createCategory,
  createProduct,
  createVariant,
  updateProduct,
  updateVariant,
} from "@/server/modules/catalogue";
import { DomainError } from "@/server/modules/errors";
import { parseMajorToMinor } from "@/lib/money";
import { formValues, toFormState, type FormState } from "./result";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** "Size: M, Color: Blue" -> { Size: "M", Color: "Blue" }. Throws a field error on malformed input. */
function parseOptions(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf(":");
    const k = i > 0 ? part.slice(0, i).trim() : "";
    const v = i > 0 ? part.slice(i + 1).trim() : "";
    if (!k || !v) {
      throw new DomainError("validation", "Check the highlighted fields.", { options: 'Use "Name: value" pairs, e.g. Size: M, Color: Blue.' });
    }
    out[k] = v;
  }
  return out;
}

function priceToMinor(raw: string, currency: string, field: string): number {
  const minor = parseMajorToMinor(raw, currency);
  if (minor === null) {
    throw new DomainError("validation", "Check the highlighted fields.", {
      [field]: `Enter an amount in ${currency}, like 199.50 (no symbols).`,
    });
  }
  return minor;
}

function intOrThrow(raw: string, field: string, label: string): number {
  if (!/^-?\d{1,9}$/.test(raw.trim())) {
    throw new DomainError("validation", "Check the highlighted fields.", { [field]: `${label} must be a whole number.` });
  }
  return Number(raw.trim());
}

const productKeys = ["name", "slug", "description", "status", "price", "categoryId", "hsnCode", "taxPercent"];

/** Blank = "use the category or store rate" (null). Otherwise a percentage with up to two decimals. */
function optionalPercentBp(raw: string | undefined, field: string): number | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) > 100) {
    throw new DomainError("validation", "Check the highlighted fields.", { [field]: "Enter a percentage from 0 to 100, for example 5 or 12.5, or leave empty." });
  }
  return Math.round(Number(t) * 100);
}

/** Create (no productId) or update a product. Creating redirects to the new product's page. */
export async function saveProductAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, [...productKeys, "storeId", "productId"]);
  let redirectTo: string | null = null;
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const store = await getStore(db, ctx, values.storeId!);
    const currency = store.currency ?? "";
    const base = {
      name: values.name!,
      description: values.description!,
      status: values.status as "draft" | "active" | "archived",
      basePriceMinor: priceToMinor(values.price!, currency, "price"),
      categoryId: values.categoryId ? values.categoryId : null,
      hsnCode: values.hsnCode!.trim() ? values.hsnCode!.trim() : null,
      taxRateBp: optionalPercentBp(values.taxPercent, "taxPercent"),
    };
    if (values.productId) {
      await updateProduct(db, ctx, store.id, values.productId, { ...base, ...(values.slug ? { slug: values.slug } : {}) });
      revalidatePath(`/app/stores/${store.id}`, "layout");
      return { ok: true, message: "Product saved.", values };
    }
    const p = await createProduct(db, ctx, store.id, { ...base, ...(values.slug ? { slug: values.slug } : {}) });
    revalidatePath(`/app/stores/${store.id}`, "layout");
    redirectTo = `/app/stores/${store.id}/products/${p.id}?created=1`;
  } catch (e) {
    return toFormState(e, values);
  }
  redirect(redirectTo);
}

export async function archiveProductAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = str(fd, "storeId");
    await archiveProduct(await getDb(), ctx, storeId, str(fd, "productId"));
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return { ok: true, message: "Product archived. It is hidden from the default list." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function restoreProductAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = str(fd, "storeId");
    await updateProduct(await getDb(), ctx, storeId, str(fd, "productId"), { status: "draft" });
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return { ok: true, message: "Product restored as a draft." };
  } catch (e) {
    return toFormState(e);
  }
}

const variantKeys = ["sku", "title", "options", "price", "trackStock", "allowNegative", "initialStock", "weightGrams"];

export async function saveVariantAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, [...variantKeys, "storeId", "productId", "variantId"]);
  try {
    const { ctx } = await requireContext();
    const db = await getDb();
    const store = await getStore(db, ctx, values.storeId!);
    const currency = store.currency ?? "";
    const common = {
      sku: values.sku!,
      title: values.title!,
      optionValues: parseOptions(values.options!),
      priceOverrideMinor: values.price!.trim() ? priceToMinor(values.price!, currency, "price") : null,
      trackStock: fd.get("trackStock") === "on",
      allowNegative: fd.get("allowNegative") === "on",
      ...(values.weightGrams!.trim() ? { weightGrams: intOrThrow(values.weightGrams!, "weightGrams", "Weight") } : {}),
    };
    if (values.variantId) {
      await updateVariant(db, ctx, store.id, values.variantId, common);
    } else {
      const initialStock = values.initialStock!.trim() ? intOrThrow(values.initialStock!, "initialStock", "Opening stock") : 0;
      await createVariant(db, ctx, store.id, values.productId!, { ...common, initialStock });
    }
    revalidatePath(`/app/stores/${store.id}`, "layout");
    // Clear the form after a successful create; keep it for edits.
    return { ok: true, message: values.variantId ? "Variant saved." : "Variant added.", values: values.variantId ? values : undefined };
  } catch (e) {
    return toFormState(e, values);
  }
}

/** Sets or clears the shipping weight of one variant (used by weight-based delivery rates). */
export async function saveVariantWeightAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "variantId", "weightGrams"]);
  try {
    const { ctx } = await requireContext();
    const raw = values.weightGrams!.trim();
    await updateVariant(await getDb(), ctx, values.storeId!, values.variantId!, { weightGrams: raw ? intOrThrow(raw, "weightGrams", "Weight") : null });
    revalidatePath(`/app/stores/${values.storeId}`, "layout");
    return { ok: true, message: raw ? "Weight saved." : "Weight cleared.", values };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function archiveVariantAction(_prev: FormState, fd: FormData): Promise<FormState> {
  try {
    const { ctx } = await requireContext();
    const storeId = str(fd, "storeId");
    await archiveVariant(await getDb(), ctx, storeId, str(fd, "variantId"));
    revalidatePath(`/app/stores/${storeId}`, "layout");
    return { ok: true, message: "Variant archived." };
  } catch (e) {
    return toFormState(e);
  }
}

export async function adjustStockAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "variantId", "direction", "quantity", "reason", "note"]);
  try {
    const { ctx } = await requireContext();
    const qty = intOrThrow(values.quantity!, "quantity", "Quantity");
    if (qty <= 0) {
      throw new DomainError("validation", "Check the highlighted fields.", { quantity: "Enter a quantity above zero." });
    }
    const delta = values.direction === "remove" ? -qty : qty;
    const res = await adjustStock(await getDb(), ctx, values.storeId!, values.variantId!, {
      delta,
      reason: values.reason as "restock",
      note: values.note || undefined,
    });
    revalidatePath(`/app/stores/${values.storeId}`, "layout");
    return { ok: true, message: `Stock updated. ${res.onHand} on hand.` };
  } catch (e) {
    return toFormState(e, values);
  }
}

export async function createCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = formValues(fd, ["storeId", "name", "slug", "hsnCode", "taxPercent"]);
  try {
    const { ctx } = await requireContext();
    await createCategory(await getDb(), ctx, values.storeId!, {
      name: values.name!,
      ...(values.slug ? { slug: values.slug } : {}),
      hsnCode: values.hsnCode!.trim() ? values.hsnCode!.trim() : null,
      taxRateBp: optionalPercentBp(values.taxPercent, "taxPercent"),
    });
    revalidatePath(`/app/stores/${values.storeId}`, "layout");
    return { ok: true, message: "Category added." };
  } catch (e) {
    return toFormState(e, values);
  }
}
