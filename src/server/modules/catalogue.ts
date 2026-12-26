/**
 * Catalogue service: categories, products, variants, inventory (native stores only).
 *
 * Rules: every function takes a server-resolved TenantContext, authorizes first, and scopes
 * every query by tenant AND store. A foreign tenant's id behaves exactly like a missing one.
 * Money is integer minor units; the currency always comes from the store.
 */
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import {
  categories,
  inventoryLevels,
  productMedia,
  products,
  stockMovements,
  variants,
  type Category,
  type InventoryLevel,
  type Product,
  type ProductStatus,
  type StockMovement,
  type StockReason,
  type Store,
  type Variant,
} from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { getStore } from "./stores";
import { noControlChars, visibleText, zodFieldErrors } from "./validation";

/* ------------------------------------------------------------ validation */

const MAX_MINOR = 2_147_483_647; // int4
const minorAmount = z
  .number({ error: "Enter a price." })
  .int("Price must be a whole number of minor units.")
  .min(0, "Price cannot be negative.")
  .max(MAX_MINOR, "Price is too large.");

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter a URL handle.")
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,63}$/, "SKU: 1–64 letters, numbers, dot, dash or underscore.");

const optionValuesSchema = z
  .record(z.string().trim().min(1).max(30), z.string().trim().min(1, "Option value is required.").max(60).refine(noControlChars, "Remove control characters from this text."))
  .refine((o) => Object.keys(o).length <= 5, "At most 5 options per variant.");

const uuidSchema = z.uuid();
const productStatusSchema = z.enum(["draft", "active", "archived"]);
const description = z.string().trim().max(5000, "Description is too long.").refine(noControlChars, "Remove control characters from this text.");

/** Tax classification code (HSN/SAC in India): digits only, as printed on invoices. */
const hsnCode = z.string().trim().regex(/^[0-9]{2,8}$/, "Use 2 to 8 digits.").nullable().optional();
/** Tax rate in basis points (1800 = 18%). Null = inherit. */
const taxRateBp = z.number().int("Use up to two decimals.").min(0, "Cannot be negative.").max(10_000, "A rate cannot exceed 100%.").nullable().optional();

const categoryInput = z.object({
  name: visibleText(2, 80, "Category name must be at least 2 characters."),
  slug: slugSchema.optional(),
  hsnCode,
  taxRateBp,
});
export type CategoryInput = z.input<typeof categoryInput>;

const productInput = z.object({
  name: visibleText(2, 120, "Product name must be at least 2 characters."),
  slug: slugSchema.optional(),
  description: description.default(""),
  status: productStatusSchema.default("draft"),
  basePriceMinor: minorAmount,
  categoryId: uuidSchema.nullable().optional(),
  hsnCode,
  taxRateBp,
});
export type ProductInput = z.input<typeof productInput>;
const productPatch = productInput.partial();

const variantInput = z.object({
  sku: skuSchema,
  title: visibleText(1, 120, "Variant title is required."),
  optionValues: optionValuesSchema.default({}),
  /** A price of its own must be above 0: at 0 the variant would silently vanish from the shop. */
  priceOverrideMinor: minorAmount.min(1, "Enter a price above 0, or leave it empty to use the base price.").nullable().optional(),
  trackStock: z.boolean().default(true),
  /** Shipping weight of one unit, grams. Null = not entered. */
  weightGrams: z.number().int("Use whole grams.").min(1, "Weight must be above zero.").max(1_000_000, "Weight is too large.").nullable().optional(),
  allowNegative: z.boolean().default(false),
  initialStock: z.number().int("Stock must be a whole number.").min(0, "Opening stock cannot be negative.").max(1_000_000).default(0),
});
export type VariantInput = z.input<typeof variantInput>;
const variantPatch = variantInput.omit({ initialStock: true }).partial();

const MAX_ON_HAND = 1_000_000_000;
const stockReasons = ["restock", "correction", "damaged", "returned", "sold", "other"] as const;
const adjustInput = z.object({
  delta: z
    .number({ error: "Enter a quantity." })
    .int("Quantity must be a whole number.")
    .refine((n) => n !== 0, "Quantity cannot be zero.")
    .refine((n) => Math.abs(n) <= 1_000_000, "Quantity is too large."),
  reason: z.enum(stockReasons, { error: "Choose a reason." }),
  note: z.string().trim().max(300, "Note is too long.").refine(noControlChars, "Remove control characters from this text.").optional(),
});
export type AdjustStockInput = z.input<typeof adjustInput>;

/** Zod 4 applies `.default()` inside `.partial()`; keep only the keys the caller actually sent. */
function onlyProvided<T extends Record<string, unknown>>(data: T, sent: object): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(data)) {
    if (Object.hasOwn(sent, k) && (sent as Record<string, unknown>)[k] !== undefined) out[k] = data[k];
  }
  return out as Partial<T>;
}

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

function assertUuid(id: string, what: string): void {
  if (!uuidSchema.safeParse(id).success) throw new DomainError("not_found", `${what} not found.`);
}

function isUniqueViolation(e: unknown, constraint?: string): boolean {
  for (let cur: unknown = e, i = 0; cur && typeof cur === "object" && i < 4; i++) {
    const err = cur as { code?: string; constraint?: string; constraint_name?: string; cause?: unknown };
    if (err.code === "23505") {
      const name = err.constraint ?? err.constraint_name;
      return !constraint || !name || name === constraint;
    }
    cur = err.cause;
  }
  return false;
}

/* --------------------------------------------------------------- scoping */

/** Resolves the store inside the caller's tenant and ensures it is catalogue-managed. */
async function nativeStore(db: Db, ctx: TenantContext, storeId: string): Promise<Store> {
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") {
    throw new DomainError(
      "validation",
      "The catalogue of a connected store is managed on the connected platform, not in DigiTechzo.",
    );
  }
  return store;
}

async function loadProduct(db: Db, ctx: TenantContext, storeId: string, productId: string): Promise<Product> {
  assertUuid(productId, "Product");
  const [p] = await db
    .select()
    .from(products)
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, productId)))
    .limit(1);
  if (!p) throw new DomainError("not_found", "Product not found.");
  return p;
}

async function loadVariant(db: Db, ctx: TenantContext, storeId: string, variantId: string): Promise<Variant> {
  assertUuid(variantId, "Variant");
  const [v] = await db
    .select()
    .from(variants)
    .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.id, variantId)))
    .limit(1);
  if (!v) throw new DomainError("not_found", "Variant not found.");
  return v;
}

async function assertCategory(db: Db, ctx: TenantContext, storeId: string, categoryId: string): Promise<void> {
  const [c] = await db
    .select({ id: categories.id, archivedAt: categories.archivedAt })
    .from(categories)
    .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, categoryId)))
    .limit(1);
  if (!c) throw new DomainError("validation", "Choose a category from this store.", { categoryId: "Choose a category from this store." });
  if (c.archivedAt) throw new DomainError("validation", "That category is archived.", { categoryId: "That category is archived." });
}

/** The same choice twice ("Size: M" and "size: m") would leave shoppers with two identical buttons. */
export const optionKey = (o: Record<string, string>) => JSON.stringify(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase(), v.trim().toLowerCase()]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1)));

/** Locks the product row, so two saves at the same moment cannot both add the same choice. */
async function assertOptionsFree(tx: Db, ctx: TenantContext, storeId: string, productId: string, options: Record<string, string>, exceptId?: string): Promise<void> {
  if (Object.keys(options).length === 0) return;
  await tx.select({ id: products.id }).from(products).where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, productId))).for("no key update");
  const rows = await tx
    .select({ id: variants.id, sku: variants.sku, options: variants.optionValues })
    .from(variants)
    .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.productId, productId), isNull(variants.archivedAt)));
  const twin = rows.find((r) => r.id !== exceptId && optionKey(r.options) === optionKey(options));
  if (twin) throw new DomainError("conflict", `Another variant (${twin.sku}) already has these options.`, { options: `Already used by ${twin.sku}. Change an option.` });
}

const audit = (tx: unknown, ctx: TenantContext, storeId: string, action: string, targetType: string, targetId: string, summary?: Record<string, unknown>) =>
  recordAudit(tx as Db, {
    tenantId: ctx.tenantId,
    storeId,
    actorType: "user",
    actorId: ctx.userId,
    action,
    targetType,
    targetId,
    summary,
  });

/* ------------------------------------------------------------ categories */

/** Two shelves with one name cannot be told apart by the merchant or the shopper. */
async function assertCategoryNameFree(tx: Db, ctx: TenantContext, storeId: string, name: string, exceptId?: string): Promise<void> {
  // One at a time per store: names without Latin letters get a random handle, so no unique rule would catch the second.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`category:${storeId}`}))`);
  if (exceptId) {
    // An unchanged name is not checked, so older twins can still have their tax corrected.
    const [own] = await tx.select({ name: categories.name }).from(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, exceptId))).limit(1);
    if (own?.name.toLowerCase() === name.toLowerCase()) return;
  }
  const [twin] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), isNull(categories.archivedAt), sql`lower(${categories.name}) = lower(${name})`, exceptId ? ne(categories.id, exceptId) : undefined))
    .limit(1);
  if (twin) throw new DomainError("conflict", "A category with this name already exists.", { name: "Already used in this store." });
}

export async function createCategory(db: Db, ctx: TenantContext, storeId: string, input: CategoryInput): Promise<Category> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const data = parse(categoryInput, input);
  // Names with no Latin letters (e.g. Tamil, Hindi) get a generated handle the merchant can edit later.
  let slug = data.slug ?? (slugify(data.name) || `category-${randomBytes(3).toString("hex")}`);
  try {
    return await db.transaction(async (tx) => {
      await assertCategoryNameFree(tx as unknown as Db, ctx, storeId, data.name);
      if (!data.slug) {
        // The merchant never sees the handle, so one still held by a renamed category must not block a new name.
        const [held] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.slug, slug), isNull(categories.archivedAt))).limit(1);
        if (held) slug = `${slug.slice(0, 50)}-${randomBytes(3).toString("hex")}`;
      }
      // A removed category still holds its handle. Adding it again brings that one back, with the details typed now.
      const [back] = await tx
        .update(categories)
        .set({ name: data.name, hsnCode: data.hsnCode ?? null, taxRateBp: data.taxRateBp ?? null, archivedAt: null, updatedAt: new Date() })
        .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.slug, slug), isNotNull(categories.archivedAt)))
        .returning();
      if (back) {
        await audit(tx, ctx, storeId, "category.restored", "category", back.id, { slug });
        return back;
      }
      const [row] = await tx
        .insert(categories)
        .values({ tenantId: ctx.tenantId, storeId, name: data.name, slug, hsnCode: data.hsnCode ?? null, taxRateBp: data.taxRateBp ?? null })
        .returning();
      await audit(tx, ctx, storeId, "category.created", "category", row!.id, { slug });
      return row!;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "A category with this URL handle already exists.", { slug: "Already in use in this store." });
    throw e;
  }
}

export async function updateCategory(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  categoryId: string,
  patch: Partial<CategoryInput>,
): Promise<Category> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  assertUuid(categoryId, "Category");
  const data = parse(categoryInput.partial(), patch);
  try {
    return await db.transaction(async (tx) => {
      if (data.name !== undefined) await assertCategoryNameFree(tx as unknown as Db, ctx, storeId, data.name, categoryId);
      const [row] = await tx
        .update(categories)
        .set({
          ...(data.name !== undefined && { name: data.name }),
          ...(data.slug !== undefined && { slug: data.slug }),
          ...(data.hsnCode !== undefined && { hsnCode: data.hsnCode }),
          ...(data.taxRateBp !== undefined && { taxRateBp: data.taxRateBp }),
          updatedAt: new Date(),
        })
        .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, categoryId), isNull(categories.archivedAt)))
        .returning();
      if (!row) throw new DomainError("not_found", "Category not found.");
      await audit(tx, ctx, storeId, "category.updated", "category", row.id, { fields: Object.keys(data) });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "A category with this URL handle already exists.", { slug: "Already in use in this store." });
    throw e;
  }
}

export async function listCategories(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  opts: { includeArchived?: boolean } = {},
): Promise<Category[]> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  return db
    .select()
    .from(categories)
    .where(
      and(
        eq(categories.tenantId, ctx.tenantId),
        eq(categories.storeId, storeId),
        opts.includeArchived ? undefined : isNull(categories.archivedAt),
      ),
    )
    .orderBy(asc(categories.name));
}

export async function getCategory(db: Db, ctx: TenantContext, storeId: string, categoryId: string): Promise<Category> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  assertUuid(categoryId, "Category");
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, categoryId)))
    .limit(1);
  if (!row) throw new DomainError("not_found", "Category not found.");
  return row;
}

export async function archiveCategory(db: Db, ctx: TenantContext, storeId: string, categoryId: string): Promise<Category> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  assertUuid(categoryId, "Category");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(categories)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, categoryId), isNull(categories.archivedAt)))
      .returning();
    if (!row) {
      // Either missing (not_found) or already archived (idempotent).
      const [existing] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, categoryId)))
        .limit(1);
      if (!existing) throw new DomainError("not_found", "Category not found.");
      return existing;
    }
    // Products leave the category so no hidden category keeps deciding their tax.
    await tx.update(products).set({ categoryId: null, updatedAt: new Date() }).where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.categoryId, row.id)));
    await audit(tx, ctx, storeId, "category.archived", "category", row.id);
    return row;
  });
}

/* -------------------------------------------------------------- products */

export async function createProduct(db: Db, ctx: TenantContext, storeId: string, input: ProductInput): Promise<Product> {
  authorize(ctx, "catalogue.write");
  const store = await nativeStore(db, ctx, storeId);
  const data = parse(productInput, input);
  const baseSlug = data.slug ?? (slugify(data.name) || `item-${randomBytes(3).toString("hex")}`);
  if (!store.currency) throw new DomainError("validation", "Set the store currency before adding products.");
  if (data.categoryId) await assertCategory(db, ctx, storeId, data.categoryId);
  // A handle the merchant typed is respected (conflict = error). One derived from the name gets -2, -3 ... when taken.
  const attempts = data.slug ? 1 : 8;
  for (let n = 1; n <= attempts; n++) {
    const slug = n === 1 ? baseSlug : `${baseSlug.slice(0, 70)}-${n}`;
    try {
      return await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(products)
          .values({
            tenantId: ctx.tenantId,
            storeId,
            categoryId: data.categoryId ?? null,
            name: data.name,
            slug,
            description: data.description,
            status: data.status,
            basePriceMinor: data.basePriceMinor,
            currency: store.currency!,
            hsnCode: data.hsnCode ?? null,
            taxRateBp: data.taxRateBp ?? null,
          })
          .returning();
        await audit(tx, ctx, storeId, "product.created", "product", row!.id, { slug, status: row!.status });
        return row!;
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      if (n === attempts) throw new DomainError("conflict", "A product with this URL handle already exists.", { slug: "Already in use in this store." });
    }
  }
  throw new DomainError("conflict", "A product with this URL handle already exists.", { slug: "Already in use in this store." });
}

export async function updateProduct(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  productId: string,
  patch: Partial<ProductInput>,
): Promise<Product> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const existing = await loadProduct(db, ctx, storeId, productId);
  const data = onlyProvided(parse(productPatch, patch), patch);
  if (data.categoryId) await assertCategory(db, ctx, storeId, data.categoryId);
  const set = {
    ...(data.name !== undefined && { name: data.name }),
    ...(data.slug !== undefined && { slug: data.slug }),
    ...(data.description !== undefined && { description: data.description }),
    ...(data.status !== undefined && { status: data.status }),
    ...(data.basePriceMinor !== undefined && { basePriceMinor: data.basePriceMinor }),
    ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
    ...(data.hsnCode !== undefined && { hsnCode: data.hsnCode }),
    ...(data.taxRateBp !== undefined && { taxRateBp: data.taxRateBp }),
    updatedAt: new Date(),
  };
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .update(products)
        .set(set)
        .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, existing.id)))
        .returning();
      if (!row) throw new DomainError("not_found", "Product not found.");
      await audit(tx, ctx, storeId, "product.updated", "product", row.id, {
        fields: Object.keys(data),
        ...(data.status && data.status !== existing.status && { statusFrom: existing.status, statusTo: data.status }),
        ...(data.basePriceMinor !== undefined && { basePriceMinorFrom: existing.basePriceMinor, basePriceMinorTo: data.basePriceMinor }),
        ...(data.taxRateBp !== undefined && data.taxRateBp !== existing.taxRateBp && { taxRateBpFrom: existing.taxRateBp, taxRateBpTo: data.taxRateBp }),
      });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "A product with this URL handle already exists.", { slug: "Already in use in this store." });
    throw e;
  }
}

export async function archiveProduct(db: Db, ctx: TenantContext, storeId: string, productId: string): Promise<Product> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const existing = await loadProduct(db, ctx, storeId, productId);
  if (existing.status === "archived") return existing;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(products)
      .set({ status: "archived", updatedAt: new Date() })
      .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, existing.id)))
      .returning();
    await audit(tx, ctx, storeId, "product.archived", "product", existing.id, { statusFrom: existing.status });
    return row!;
  });
}

export interface ProductListFilters {
  q?: string;
  status?: ProductStatus | "all";
  categoryId?: string;
  limit?: number;
  offset?: number;
}
export interface ProductListRow extends Product {
  categoryName: string | null;
  variantCount: number;
  /** Sum of on-hand over active tracked variants; null when no variant tracks stock. */
  stockOnHand: number | null;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Archived products are hidden unless `status` is "archived" or "all". */
export async function listProducts(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  filters: ProductListFilters = {},
): Promise<{ rows: ProductListRow[]; total: number }> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  const status = filters.status ?? "visible";
  const q = filters.q?.trim().slice(0, 100);
  if (filters.categoryId) assertUuid(filters.categoryId, "Category");
  const statusCond =
    status === "all" ? undefined : status === "archived" || status === "draft" || status === "active" ? eq(products.status, status) : ne(products.status, "archived");
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const where = and(
    eq(products.tenantId, ctx.tenantId),
    eq(products.storeId, storeId),
    statusCond,
    filters.categoryId ? eq(products.categoryId, filters.categoryId) : undefined,
    pattern
      ? or(
          ilike(products.name, pattern),
          ilike(products.slug, pattern),
          exists(
            db
              .select({ one: sql`1` })
              .from(variants)
              .where(
                and(
                  eq(variants.tenantId, products.tenantId),
                  eq(variants.storeId, products.storeId),
                  eq(variants.productId, products.id),
                  ilike(variants.sku, pattern),
                ),
              ),
          ),
        )
      : undefined,
  );
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Number.isFinite(filters.offset) ? Math.min(Math.max(Math.trunc(filters.offset ?? 0), 0), 10_000_000) : 0;

  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(products).where(where);
  const rows = await db
    .select({
      product: products,
      categoryName: categories.name,
      variantCount: sql<number>`(select count(*)::int from ${variants} v where v.tenant_id = ${products.tenantId} and v.store_id = ${products.storeId} and v.product_id = ${products.id} and v.archived_at is null)`,
      stockOnHand: sql<number | null>`(select sum(i.on_hand)::float8 from ${variants} v join ${inventoryLevels} i on i.variant_id = v.id and i.tenant_id = v.tenant_id and i.store_id = v.store_id where v.tenant_id = ${products.tenantId} and v.store_id = ${products.storeId} and v.product_id = ${products.id} and v.archived_at is null and v.track_stock)`,
    })
    .from(products)
    .leftJoin(categories, and(eq(categories.tenantId, products.tenantId), eq(categories.storeId, products.storeId), eq(categories.id, products.categoryId)))
    .where(where)
    .orderBy(desc(products.updatedAt), asc(products.id))
    .limit(limit)
    .offset(offset);
  return {
    total,
    rows: rows.map((r) => ({
      ...r.product,
      categoryName: r.categoryName,
      variantCount: Number(r.variantCount),
      stockOnHand: r.stockOnHand === null ? null : Number(r.stockOnHand),
    })),
  };
}

export interface VariantWithStock extends Variant {
  onHand: number;
  allowNegative: boolean;
}
export interface ProductDetail {
  product: Product;
  category: Category | null;
  variants: VariantWithStock[];
}

export async function getProduct(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  productId: string,
  opts: { includeArchivedVariants?: boolean } = {},
): Promise<ProductDetail> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  const product = await loadProduct(db, ctx, storeId, productId);
  const [category] = product.categoryId
    ? await db
        .select()
        .from(categories)
        .where(and(eq(categories.tenantId, ctx.tenantId), eq(categories.storeId, storeId), eq(categories.id, product.categoryId)))
    : [];
  const rows = await db
    .select({ variant: variants, onHand: inventoryLevels.onHand, allowNegative: inventoryLevels.allowNegative })
    .from(variants)
    .innerJoin(
      inventoryLevels,
      and(
        eq(inventoryLevels.tenantId, variants.tenantId),
        eq(inventoryLevels.storeId, variants.storeId),
        eq(inventoryLevels.variantId, variants.id),
      ),
    )
    .where(
      and(
        eq(variants.tenantId, ctx.tenantId),
        eq(variants.storeId, storeId),
        eq(variants.productId, product.id),
        opts.includeArchivedVariants ? undefined : isNull(variants.archivedAt),
      ),
    )
    .orderBy(asc(variants.createdAt), asc(variants.id));
  return {
    product,
    category: category ?? null,
    variants: rows.map((r) => ({ ...r.variant, onHand: r.onHand, allowNegative: r.allowNegative })),
  };
}

/* -------------------------------------------------------------- variants */

export async function createVariant(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  productId: string,
  input: VariantInput,
): Promise<{ variant: Variant; inventory: InventoryLevel }> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const product = await loadProduct(db, ctx, storeId, productId);
  if (product.status === "archived") {
    throw new DomainError("validation", "Restore this archived product before adding variants.");
  }
  const data = parse(variantInput, input);
  if (!data.trackStock && data.initialStock > 0) {
    throw new DomainError("validation", "Opening stock needs stock tracking turned on.", { initialStock: "Turn on stock tracking to set opening stock." });
  }
  try {
    return await db.transaction(async (tx) => {
      await assertOptionsFree(tx as unknown as Db, ctx, storeId, product.id, data.optionValues);
      const [variant] = await tx
        .insert(variants)
        .values({
          tenantId: ctx.tenantId,
          storeId,
          productId: product.id,
          sku: data.sku,
          title: data.title,
          optionValues: data.optionValues,
          priceOverrideMinor: data.priceOverrideMinor ?? null,
          trackStock: data.trackStock,
          weightGrams: data.weightGrams ?? null,
        })
        .returning();
      const [inventory] = await tx
        .insert(inventoryLevels)
        .values({
          tenantId: ctx.tenantId,
          storeId,
          variantId: variant!.id,
          onHand: data.initialStock,
          allowNegative: data.allowNegative,
        })
        .returning();
      if (data.initialStock > 0) {
        await tx.insert(stockMovements).values({
          tenantId: ctx.tenantId,
          storeId,
          variantId: variant!.id,
          delta: data.initialStock,
          onHandAfter: data.initialStock,
          reason: "initial",
          actorType: "user",
          actorId: ctx.userId,
        });
      }
      await audit(tx, ctx, storeId, "variant.created", "variant", variant!.id, { sku: data.sku, productId: product.id, initialStock: data.initialStock });
      return { variant: variant!, inventory: inventory! };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "This SKU is already used in this store.", { sku: "Already in use in this store." });
    throw e;
  }
}

export async function updateVariant(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  variantId: string,
  patch: Partial<Omit<VariantInput, "initialStock">>,
): Promise<Variant> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const existing = await loadVariant(db, ctx, storeId, variantId);
  if (existing.archivedAt) throw new DomainError("validation", "This variant is archived. Restore it before changing it.");
  const data = onlyProvided(parse(variantPatch, patch), patch);
  try {
    return await db.transaction(async (tx) => {
      // Only a changed choice is checked, so older twins can still have their price or SKU corrected.
      if (data.optionValues !== undefined && optionKey(data.optionValues) !== optionKey(existing.optionValues)) {
        await assertOptionsFree(tx as unknown as Db, ctx, storeId, existing.productId, data.optionValues, existing.id);
      }
      if (data.allowNegative !== undefined) {
        const lvl = await tx
          .select()
          .from(inventoryLevels)
          .where(and(eq(inventoryLevels.tenantId, ctx.tenantId), eq(inventoryLevels.storeId, storeId), eq(inventoryLevels.variantId, existing.id)))
          .for("update");
        if (lvl[0] && !data.allowNegative && lvl[0].onHand < 0) {
          throw new DomainError("validation", "Stock is currently negative. Restock before disallowing backorders.", {
            allowNegative: "Stock is negative; restock first.",
          });
        }
        await tx
          .update(inventoryLevels)
          .set({ allowNegative: data.allowNegative, updatedAt: new Date() })
          .where(and(eq(inventoryLevels.tenantId, ctx.tenantId), eq(inventoryLevels.storeId, storeId), eq(inventoryLevels.variantId, existing.id)));
      }
      const [row] = await tx
        .update(variants)
        .set({
          ...(data.sku !== undefined && { sku: data.sku }),
          ...(data.title !== undefined && { title: data.title }),
          ...(data.optionValues !== undefined && { optionValues: data.optionValues }),
          ...(data.priceOverrideMinor !== undefined && { priceOverrideMinor: data.priceOverrideMinor }),
          ...(data.trackStock !== undefined && { trackStock: data.trackStock }),
          ...(data.weightGrams !== undefined && { weightGrams: data.weightGrams }),
          updatedAt: new Date(),
        })
        .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.id, existing.id)))
        .returning();
      await audit(tx, ctx, storeId, "variant.updated", "variant", existing.id, { fields: Object.keys(data) });
      return row!;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "This SKU is already used in this store.", { sku: "Already in use in this store." });
    throw e;
  }
}

export async function archiveVariant(db: Db, ctx: TenantContext, storeId: string, variantId: string): Promise<Variant> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const existing = await loadVariant(db, ctx, storeId, variantId);
  if (existing.archivedAt) return existing;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(variants)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.id, existing.id)))
      .returning();
    // Its photos stay with the product; they no longer belong to a choice nobody can pick.
    await tx.update(productMedia).set({ variantId: null }).where(and(eq(productMedia.tenantId, ctx.tenantId), eq(productMedia.storeId, storeId), eq(productMedia.variantId, existing.id)));
    await audit(tx, ctx, storeId, "variant.archived", "variant", existing.id, { sku: existing.sku });
    return row!;
  });
}

/** Brings an archived variant back with its SKU, price and stock as they were. */
export async function restoreVariant(db: Db, ctx: TenantContext, storeId: string, variantId: string): Promise<Variant> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const existing = await loadVariant(db, ctx, storeId, variantId);
  if (!existing.archivedAt) return existing;
  const product = await loadProduct(db, ctx, storeId, existing.productId);
  if (product.status === "archived") throw new DomainError("validation", "Restore this archived product before restoring its variants.");
  return db.transaction(async (tx) => {
    await assertOptionsFree(tx as unknown as Db, ctx, storeId, existing.productId, existing.optionValues, existing.id);
    const [row] = await tx
      .update(variants)
      .set({ archivedAt: null, updatedAt: new Date() })
      .where(and(eq(variants.tenantId, ctx.tenantId), eq(variants.storeId, storeId), eq(variants.id, existing.id)))
      .returning();
    await audit(tx, ctx, storeId, "variant.restored", "variant", existing.id, { sku: existing.sku });
    return row!;
  });
}

/* ------------------------------------------------------------- inventory */

/**
 * Atomic stock change. The single UPDATE both locks the inventory row and enforces the
 * no-negative rule (unless the variant explicitly allows it), so concurrent adjustments
 * serialize and can never drive stock below zero. The ledger row and audit entry are
 * written in the same transaction.
 */
export async function adjustStock(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  variantId: string,
  input: AdjustStockInput,
): Promise<{ onHand: number; movement: StockMovement }> {
  authorize(ctx, "catalogue.write");
  await nativeStore(db, ctx, storeId);
  const data = parse(adjustInput, input);
  const variant = await loadVariant(db, ctx, storeId, variantId);
  if (variant.archivedAt) throw new DomainError("validation", "This variant is archived.");
  const [owner] = await db
    .select({ status: products.status })
    .from(products)
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), eq(products.id, variant.productId)))
    .limit(1);
  if (owner?.status === "archived") throw new DomainError("validation", "This product is archived. Restore it before changing stock.");
  if (!variant.trackStock) {
    throw new DomainError("validation", "Stock tracking is off for this variant. Turn it on to adjust stock.");
  }
  if ((data.reason === "restock" || data.reason === "returned") && data.delta < 0) {
    throw new DomainError("validation", "A restock or return must add stock.", { delta: "Enter a positive quantity." });
  }
  if ((data.reason === "damaged" || data.reason === "sold") && data.delta > 0) {
    throw new DomainError("validation", "Damaged or sold stock must be removed.", { delta: "Enter a negative quantity." });
  }
  return db.transaction(async (tx) => {
    const { level, movement } = await applyStockDelta(tx as unknown as Db, {
      tenantId: ctx.tenantId,
      storeId,
      variantId: variant.id,
      delta: data.delta,
      reason: data.reason,
      note: data.note || null,
      actorType: "user",
      actorId: ctx.userId,
    });
    await audit(tx, ctx, storeId, "inventory.adjusted", "variant", variant.id, {
      sku: variant.sku,
      delta: data.delta,
      reason: data.reason,
      onHandAfter: level.onHand,
    });
    return { onHand: level.onHand, movement };
  });
}

/**
 * The single atomic stock mutation shared by merchant adjustments and system flows (checkout,
 * cancellation). The one UPDATE locks the inventory row and enforces the no-negative rule, so
 * concurrent callers serialize and stock can never go below zero unless the variant allows it.
 * Must run inside the caller's transaction; the ledger row is written with the change. No
 * authorization here: callers authorize (merchant) or are trusted server flows (system).
 */
export async function applyStockDelta(
  tx: Db,
  p: {
    tenantId: string;
    storeId: string;
    variantId: string;
    delta: number;
    reason: StockReason;
    note?: string | null;
    actorType: "user" | "system";
    actorId?: string | null;
    /** When set, the same key in the same store never applies twice: a repeat returns the first movement and changes nothing. */
    idempotencyKey?: string;
  },
): Promise<{ level: InventoryLevel; movement: StockMovement }> {
  if (p.idempotencyKey) {
    const [prior] = await tx
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.tenantId, p.tenantId), eq(stockMovements.storeId, p.storeId), eq(stockMovements.idempotencyKey, p.idempotencyKey)))
      .limit(1);
    if (prior) {
      const [current] = await tx
        .select()
        .from(inventoryLevels)
        .where(and(eq(inventoryLevels.tenantId, p.tenantId), eq(inventoryLevels.storeId, p.storeId), eq(inventoryLevels.variantId, prior.variantId)));
      if (current) return { level: current, movement: prior };
    }
  }
  const [level] = await tx
    .update(inventoryLevels)
    .set({ onHand: sql`${inventoryLevels.onHand} + ${p.delta}`, updatedAt: new Date() })
    .where(
      and(
        eq(inventoryLevels.tenantId, p.tenantId),
        eq(inventoryLevels.storeId, p.storeId),
        eq(inventoryLevels.variantId, p.variantId),
        or(eq(inventoryLevels.allowNegative, true), sql`${inventoryLevels.onHand}::bigint + ${p.delta} >= 0`),
        sql`${inventoryLevels.onHand}::bigint + ${p.delta} <= ${MAX_ON_HAND}`,
      ),
    )
    .returning();
  if (!level) {
    const [current] = await tx
      .select({ onHand: inventoryLevels.onHand })
      .from(inventoryLevels)
      .where(and(eq(inventoryLevels.tenantId, p.tenantId), eq(inventoryLevels.storeId, p.storeId), eq(inventoryLevels.variantId, p.variantId)));
    if (!current) throw new DomainError("not_found", "Inventory record not found.");
    if (current.onHand + p.delta > MAX_ON_HAND) {
      throw new DomainError("validation", `Stock cannot exceed ${MAX_ON_HAND.toLocaleString("en")} units.`, { delta: "Quantity is too large." });
    }
    throw new DomainError("conflict", `Not enough stock: ${current.onHand} on hand, cannot remove ${Math.abs(p.delta)}.`, {
      delta: `Only ${current.onHand} on hand.`,
    });
  }
  const [movement] = await tx
    .insert(stockMovements)
    .values({
      tenantId: p.tenantId,
      storeId: p.storeId,
      variantId: p.variantId,
      delta: p.delta,
      onHandAfter: level.onHand,
      reason: p.reason,
      note: p.note || null,
      actorType: p.actorType,
      actorId: p.actorId ?? null,
      idempotencyKey: p.idempotencyKey ?? null,
    })
    .returning();
  return { level, movement: movement! };
}

export async function listStockMovements(
  db: Db,
  ctx: TenantContext,
  storeId: string,
  variantId: string,
  limit = 25,
): Promise<StockMovement[]> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  const variant = await loadVariant(db, ctx, storeId, variantId);
  return db
    .select()
    .from(stockMovements)
    .where(and(eq(stockMovements.tenantId, ctx.tenantId), eq(stockMovements.storeId, storeId), eq(stockMovements.variantId, variant.id)))
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(Math.min(Math.max(limit, 1), 200));
}

/** Variants (with stock) across several products, for list views. */
export async function countProductsByStatus(db: Db, ctx: TenantContext, storeId: string): Promise<Record<ProductStatus, number>> {
  authorize(ctx, "catalogue.read");
  await nativeStore(db, ctx, storeId);
  const rows = await db
    .select({ status: products.status, n: sql<number>`count(*)::int` })
    .from(products)
    .where(and(eq(products.tenantId, ctx.tenantId), eq(products.storeId, storeId), inArray(products.status, ["draft", "active", "archived"])))
    .groupBy(products.status);
  const out: Record<ProductStatus, number> = { draft: 0, active: 0, archived: 0 };
  for (const r of rows) out[r.status] = Number(r.n);
  return out;
}
