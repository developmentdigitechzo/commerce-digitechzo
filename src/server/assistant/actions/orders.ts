import { z } from "zod";
import { listOrders } from "@/server/modules/orders";
import { INSIGHT_PERIODS, summarizeOrders } from "@/server/modules/store-insights";
import { orderStatusMeta, paymentStatusMeta } from "@/lib/order-status";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { defineAction, type ActionModule } from "../types";
import { clarify, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const PERIOD_LABEL = { today: "today", yesterday: "yesterday", "7d": "in the last 7 days", "30d": "in the last 30 days" } as const;
const statusLabel = (s: string) => (orderStatusMeta as Record<string, { label: string }>)[s]?.label ?? s;

export const ordersActions: ActionModule = {
  module: "orders",
  actions: [
    defineAction({
      name: "orders.summary",
      title: "Checking orders",
      description: "Counts orders for a period (today, yesterday, last 7 days, last 30 days): total, by status, and order value per currency.",
      input: z.object({ period: z.enum(INSIGHT_PERIODS).default("today"), store }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const sum = await summarizeOrders(env.db, env.ctx, s.id, { period: input.period, now: env.now });
        const when = PERIOD_LABEL[input.period];
        const byStatus = Object.entries(sum.byStatus).map(([k, n]) => ({ label: statusLabel(k), count: n }));
        const byCurrency = sum.byCurrency.map((c) => ({ currency: c.currency, orders: c.orders, value: formatMinor(c.valueMinor, c.currency) }));
        const valueText = byCurrency.length ? ` Order value (cancelled orders left out): ${byCurrency.map((c) => c.value).join(" + ")}.` : "";
        const summary =
          sum.total === 0
            ? `No orders ${when} for ${s.name}.`
            : `${s.name} received ${sum.total} order${sum.total === 1 ? "" : "s"} ${when}.${valueText}`;
        return {
          status: "done",
          summary,
          cards: [
            {
              kind: "orders_summary",
              title: `Orders ${when}`,
              total: sum.total,
              byStatus,
              byCurrency,
              note: `Counted from saved orders in the store time zone (${sum.timeZone}).`,
              href: storeHref(s, "/orders"),
            },
          ],
          data: { period: input.period, total: sum.total, byStatus: sum.byStatus, byCurrency: sum.byCurrency, timeZone: sum.timeZone },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "orders.list_recent",
      title: "Listing recent orders",
      description: "Lists the newest orders (number, total, status). Optional status filter.",
      input: z.object({
        limit: z.number().int().min(1).max(10).default(5),
        status: z.enum(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled", "all"]).default("all"),
        store,
      }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const { rows, total } = await listOrders(env.db, env.ctx, s.id, { limit: input.limit, status: input.status });
        return {
          status: "done",
          summary: rows.length === 0 ? `No ${input.status === "all" ? "" : `${input.status} `}orders yet in ${s.name}.` : `Here are the latest ${rows.length} of ${total} order${total === 1 ? "" : "s"} in ${s.name}.`,
          cards: [
            {
              kind: "list",
              title: "Recent orders",
              empty: "No orders yet.",
              items: rows.map((o) => ({
                primary: `#${o.orderNumber} · ${formatMinor(o.totalMinor, o.currency)}`,
                secondary: `${statusLabel(o.status)} · ${formatDateTime(o.placedAt, s.timezone)}`,
                href: storeHref(s, `/orders/${o.id}`),
              })),
              href: storeHref(s, "/orders"),
              hrefLabel: "Open orders",
            },
          ],
          // No customer names, emails, phones or addresses leave the server towards a model.
          data: { total, orders: rows.map((o) => ({ number: o.orderNumber, status: o.status, totalMinor: o.totalMinor, currency: o.currency })) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "orders.find",
      title: "Finding the order",
      description: "Finds one order by its order number and shows status, payment and total.",
      input: z.object({ orderNumber: z.number().int().min(1).max(999_999_999), store }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const { rows } = await listOrders(env.db, env.ctx, s.id, { q: String(input.orderNumber), limit: 5 });
        const o = rows.find((r) => r.orderNumber === input.orderNumber);
        if (!o) return clarify(`I could not find order #${input.orderNumber} in ${s.name}.`, ["Show recent orders"]);
        const pay = (paymentStatusMeta as Record<string, { label: string }>)[o.paymentStatus]?.label ?? o.paymentStatus;
        return {
          status: "done",
          summary: `Order #${o.orderNumber} is ${statusLabel(o.status).toLowerCase()} (${pay.toLowerCase()}), total ${formatMinor(o.totalMinor, o.currency)}.`,
          cards: [
            {
              kind: "facts",
              title: `Order #${o.orderNumber}`,
              rows: [
                { label: "Status", value: statusLabel(o.status) },
                { label: "Payment", value: pay },
                { label: "Total", value: formatMinor(o.totalMinor, o.currency) },
                { label: "Items", value: String(o.itemCount) },
                { label: "Placed", value: formatDateTime(o.placedAt, s.timezone) },
              ],
              href: storeHref(s, `/orders/${o.id}`),
              hrefLabel: "Open order",
            },
          ],
          data: { number: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, totalMinor: o.totalMinor, currency: o.currency, items: o.itemCount },
          target: { type: "order", id: o.id, storeId: s.id },
        };
      },
    }),
  ],
};
