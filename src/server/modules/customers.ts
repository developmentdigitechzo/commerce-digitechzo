/**
 * Merchant view of a store's customers (people who ordered or created an account). Read-only.
 * Authorised with `customers.read`; money totals are returned only to roles that may see amounts.
 */
import { and, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/server/db/factory";
import { buyerAccounts, orders, productReviews, products, storeCustomers, type Order, type ReviewStatus } from "@/server/db/schema";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { currentConsent } from "./automation-consent";
import { DomainError } from "./errors";
import { escapeLike, merchantNativeStore } from "./order-core";

export const CUSTOMERS_PAGE_SIZE = 25;

export interface CustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  marketingConsent: boolean;
  createdAt: Date;
  orderCount: number;
  hasAccount: boolean;
}

export async function listCustomers(db: Db, ctx: TenantContext, storeId: string, opts: { q?: string; page?: number } = {}): Promise<{ rows: CustomerRow[]; total: number; page: number; totalPages: number }> {
  authorize(ctx, "customers.read");
  await merchantNativeStore(db, ctx, storeId);
  const q = String(opts.q ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100);
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const where = and(
    eq(storeCustomers.tenantId, ctx.tenantId),
    eq(storeCustomers.storeId, storeId),
    // The shared "walk-in" record behind anonymous counter bills is not a real customer.
    sql`${storeCustomers.phone} is distinct from 'walk-in'`,
    pattern ? or(ilike(storeCustomers.name, pattern), ilike(storeCustomers.email, pattern), ilike(storeCustomers.phone, pattern)) : undefined,
  );
  const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)::int` }).from(storeCustomers).where(where);
  const totalPages = Math.max(1, Math.ceil(total / CUSTOMERS_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.trunc(Number(opts.page)) || 1), totalPages);
  const rows = await db
    .select({ id: storeCustomers.id, name: storeCustomers.name, email: storeCustomers.email, phone: storeCustomers.phone, marketingConsent: storeCustomers.marketingConsent, createdAt: storeCustomers.createdAt })
    .from(storeCustomers)
    .where(where)
    .orderBy(desc(storeCustomers.createdAt), desc(storeCustomers.id))
    .limit(CUSTOMERS_PAGE_SIZE)
    .offset((page - 1) * CUSTOMERS_PAGE_SIZE);
  const ids = rows.map((r) => r.id);
  const [counts, accounts] = ids.length
    ? await Promise.all([
        db.select({ id: orders.customerId, n: sql<number>`count(*)::int` }).from(orders).where(and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), inArray(orders.customerId, ids))).groupBy(orders.customerId),
        db.select({ id: buyerAccounts.customerId }).from(buyerAccounts).where(and(eq(buyerAccounts.tenantId, ctx.tenantId), eq(buyerAccounts.storeId, storeId), inArray(buyerAccounts.customerId, ids))),
      ])
    : [[], []];
  const byCount = new Map(counts.map((c) => [c.id, Number(c.n)]));
  const withAccount = new Set(accounts.map((a) => a.id));
  return { total, page, totalPages, rows: rows.map((r) => ({ ...r, orderCount: byCount.get(r.id) ?? 0, hasAccount: withAccount.has(r.id) })) };
}

export interface CustomerDetail {
  customer: { id: string; name: string; email: string | null; phone: string | null; createdAt: Date; marketingConsent: boolean; consentAt: Date | null };
  /** Latest append-only consent record for the email (marketing): what automations obey. "none" = never recorded. */
  emailConsentRecord: "granted" | "revoked" | "none";
  orderCount: number;
  /** Value of non-cancelled orders per currency. Null when the viewer's role may not see amounts. */
  totals: { currency: string; totalMinor: number; orders: number }[] | null;
  recentOrders: Pick<Order, "id" | "orderNumber" | "status" | "shippingMethod" | "source" | "paymentStatus" | "totalMinor" | "currency" | "placedAt">[];
  account: { createdAt: Date; emailVerified: boolean; deletionRequestedAt: Date | null } | null;
  reviews: { id: string; productName: string; rating: number; status: ReviewStatus; createdAt: Date }[];
}

export async function getCustomerDetail(db: Db, ctx: TenantContext, storeId: string, customerId: string): Promise<CustomerDetail> {
  authorize(ctx, "customers.read");
  await merchantNativeStore(db, ctx, storeId);
  const missing = () => new DomainError("not_found", "Customer not found.");
  if (!z.uuid().safeParse(customerId).success) throw missing();
  const [c] = await db
    .select()
    .from(storeCustomers)
    .where(and(eq(storeCustomers.tenantId, ctx.tenantId), eq(storeCustomers.storeId, storeId), eq(storeCustomers.id, customerId)))
    .limit(1);
  if (!c) throw missing();
  const orderScope = and(eq(orders.tenantId, ctx.tenantId), eq(orders.storeId, storeId), eq(orders.customerId, c.id));
  const [[{ n } = { n: 0 }], totals, recentOrders, [account]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(orders).where(orderScope),
    db
      .select({ currency: orders.currency, totalMinor: sql<number>`coalesce(sum(${orders.totalMinor}), 0)::bigint`.mapWith(Number), orders: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(orderScope, ne(orders.status, "cancelled")))
      .groupBy(orders.currency)
      .limit(10),
    db
      .select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, shippingMethod: orders.shippingMethod, source: orders.source, paymentStatus: orders.paymentStatus, totalMinor: orders.totalMinor, currency: orders.currency, placedAt: orders.placedAt })
      .from(orders)
      .where(orderScope)
      .orderBy(desc(orders.placedAt))
      .limit(10),
    db
      .select({ id: buyerAccounts.id, createdAt: buyerAccounts.createdAt, verifiedAt: buyerAccounts.emailVerifiedAt, deletionRequestedAt: buyerAccounts.deletionRequestedAt })
      .from(buyerAccounts)
      .where(and(eq(buyerAccounts.tenantId, ctx.tenantId), eq(buyerAccounts.storeId, storeId), eq(buyerAccounts.customerId, c.id)))
      .limit(1),
  ]);
  const reviews = account
    ? await db
        .select({ id: productReviews.id, productName: products.name, rating: productReviews.rating, status: productReviews.status, createdAt: productReviews.createdAt })
        .from(productReviews)
        .innerJoin(products, and(eq(products.tenantId, productReviews.tenantId), eq(products.storeId, productReviews.storeId), eq(products.id, productReviews.productId)))
        .where(and(eq(productReviews.tenantId, ctx.tenantId), eq(productReviews.storeId, storeId), eq(productReviews.accountId, account.id)))
        .orderBy(desc(productReviews.createdAt))
        .limit(20)
    : [];
  const emailConsentRecord = c.email ? await currentConsent(db, { tenantId: ctx.tenantId, storeId, contact: c.email, channel: "email", purpose: "marketing" }) : "none";
  return {
    customer: { id: c.id, name: c.name, email: c.email, phone: c.phone, createdAt: c.createdAt, marketingConsent: c.marketingConsent, consentAt: c.consentAt },
    emailConsentRecord,
    orderCount: n,
    totals: can(ctx.role, "analytics.read") ? totals : null,
    recentOrders,
    account: account ? { createdAt: account.createdAt, emailVerified: account.verifiedAt !== null, deletionRequestedAt: account.deletionRequestedAt } : null,
    reviews,
  };
}
