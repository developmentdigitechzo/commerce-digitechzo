/**
 * Assistant actions for unified operations: today's counter sales (read), stock count status (read), the day
 * summary (read) and closing the day (money: always asks the merchant to confirm first). Compact facts only:
 * no customer names, phones or addresses leave the server towards a model.
 */
import { z } from "zod";
import { formatMinor } from "@/lib/money";
import { listCounterSales } from "@/server/modules/counter";
import { closeDay, getDayStatus } from "@/server/modules/day-close";
import { currentStockAudit } from "@/server/modules/stock-audit";
import { defineAction, type ActionModule } from "../types";
import { clarify, parsePrice, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const date = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Store-local date YYYY-MM-DD. Omit for today.");
const amount = z.union([z.number(), z.string()]).describe("The cash counted in the till, in the store currency, e.g. 12500 or 12500.50");

export const opsActions: ActionModule = {
  module: "ops",
  actions: [
    defineAction({
      name: "counter.today",
      title: "Checking today's counter sales",
      description: "Counter (shop) billing today: number of bills, total by cash / card at counter / UPI at counter as recorded by staff, voided bills.",
      input: z.object({ store }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const day = await getDayStatus(env.db, env.ctx, s.id, undefined, env.now);
        const c = day.summary.counter;
        const bills = c.cash.count + c.card.count + c.upi.count;
        const total = c.cash.totalMinor + c.card.totalMinor + c.upi.totalMinor;
        const m = (n: number) => formatMinor(n, s.currency ?? "INR");
        const recent = env.ctx.role === "analyst" ? [] : await listCounterSales(env.db, env.ctx, s.id, { date: day.date, limit: 5 }).catch(() => []);
        return {
          status: "done",
          summary: bills === 0 ? `No counter bills yet today (${day.date}) in ${s.name}.` : `${s.name} has ${bills} counter bill${bills === 1 ? "" : "s"} today, ${m(total)}: cash ${m(c.cash.totalMinor)}, card ${m(c.card.totalMinor)}, UPI ${m(c.upi.totalMinor)} (as recorded by staff).${day.summary.voidedCounterBills ? ` ${day.summary.voidedCounterBills} bill(s) voided.` : ""}`,
          cards: [
            {
              kind: "facts",
              title: `Counter sales ${day.date}`,
              rows: [
                { label: "Cash", value: `${m(c.cash.totalMinor)} (${c.cash.count})` },
                { label: "Card at counter", value: `${m(c.card.totalMinor)} (${c.card.count})` },
                { label: "UPI at counter", value: `${m(c.upi.totalMinor)} (${c.upi.count})` },
                { label: "Voided bills", value: String(day.summary.voidedCounterBills) },
              ],
              href: storeHref(s, "/counter"),
              hrefLabel: "Open counter billing",
            },
            ...(recent.length ? [{ kind: "list" as const, title: "Latest bills", items: recent.map((b) => ({ primary: `Bill #${b.orderNumber} · ${m(b.totalMinor)}`, secondary: b.voided ? "Voided" : b.tender, href: storeHref(s, `/counter/bills/${b.orderId}`) })) }] : []),
          ],
          data: { date: day.date, bills, totalMinor: total, cashMinor: c.cash.totalMinor, cardMinor: c.card.totalMinor, upiMinor: c.upi.totalMinor, voided: day.summary.voidedCounterBills, currency: s.currency },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "stock.audit_status",
      title: "Checking the stock count",
      description: "Shows the stock count (audit) in progress: status, how many items are counted, how many differ from the system.",
      input: z.object({ store }),
      permission: "stock.audit",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const r = await currentStockAudit(env.db, env.ctx, s.id);
        if (!r) return { status: "done", summary: `No stock count is in progress in ${s.name}. Start one in Stock count.`, cards: [{ kind: "link", title: "Stock count", href: storeHref(s, "/stock-audit"), label: "Open stock count" }], data: { inProgress: false }, target: { type: "store", id: s.id, storeId: s.id } };
        const t = r.totals;
        const label = { draft: "not started", counting: "counting", reviewed: "reviewed, waiting to be applied", applied: "applied", cancelled: "cancelled" }[r.audit.status] ?? r.audit.status;
        return {
          status: "done",
          summary: `"${r.audit.title}" in ${s.name} is ${label}. ${t.counted} of ${t.lines} items counted${r.audit.status === "reviewed" ? `, ${t.withVariance} with a difference (${t.shortUnits} units short, ${t.surplusUnits} extra)` : ""}.`,
          cards: [{ kind: "facts", title: r.audit.title, rows: [{ label: "Status", value: label }, { label: "Counted", value: `${t.counted} of ${t.lines}` }, { label: "With a difference", value: String(t.withVariance) }], href: storeHref(s, `/stock-audit/${r.audit.id}`), hrefLabel: "Open count" }],
          data: { inProgress: true, status: r.audit.status, lines: t.lines, counted: t.counted, withVariance: t.withVariance, shortUnits: t.shortUnits, surplusUnits: t.surplusUnits },
          target: { type: "stock_audit", id: r.audit.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "day.summary",
      title: "Summarising the day",
      description: "Day summary for a store-local date (default today): sales by payment method, discounts, tax, refunds, expected cash, and whether the day is closed.",
      input: z.object({ date, store }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const d = await getDayStatus(env.db, env.ctx, s.id, input.date, env.now);
        const x = d.summary;
        const m = (n: number) => formatMinor(n, s.currency ?? "INR");
        const state = d.closing?.status === "closed" ? "closed" : d.closing ? "reopened" : "open";
        return {
          status: "done",
          summary: `${d.date} in ${s.name} (${state}): sales ${m(x.salesMinor)}, discounts ${m(x.discountMinor)}, tax ${m(x.taxMinor)}, refunds ${m(x.refundsMinor)}. Expected cash in the till ${m(d.expectedCashMinor)}${d.closing?.status === "closed" ? `, counted ${m(d.closing.countedCashMinor)} (difference ${m(d.closing.varianceMinor)})` : ""}.`,
          cards: [
            {
              kind: "facts",
              title: `Day ${d.date}`,
              rows: [
                { label: "Counter cash", value: m(x.counter.cash.totalMinor) },
                { label: "Counter card", value: m(x.counter.card.totalMinor) },
                { label: "Counter UPI", value: m(x.counter.upi.totalMinor) },
                { label: "Online paid", value: m(x.online.paid.totalMinor) },
                { label: "Refunds", value: m(x.refundsMinor) },
                { label: "Expected cash", value: m(d.expectedCashMinor) },
                { label: "State", value: state },
              ],
              href: storeHref(s, `/day-close?date=${d.date}`),
              hrefLabel: "Open day close",
            },
          ],
          data: { date: d.date, state, salesMinor: x.salesMinor, discountMinor: x.discountMinor, taxMinor: x.taxMinor, refundsMinor: x.refundsMinor, expectedCashMinor: d.expectedCashMinor, currency: s.currency },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "day.close",
      title: "Closing the day",
      description: "Closes the day for a store with the cash the merchant counted. Always asks to confirm: a closed day cannot be edited (only the owner can reopen it).",
      input: z.object({ cashCounted: amount, date, store }),
      permission: "day.close",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const d = await getDayStatus(env.db, env.ctx, s.id, input.date, env.now);
        if (d.closing?.status === "closed") return { status: "not_available", summary: `${d.date} is already closed. Only the owner can reopen it (Day close page).` };
        const counted = parsePrice(input.cashCounted, s, "counted cash");
        const m = (n: number) => formatMinor(n, s.currency ?? "INR");
        return {
          title: "Close the day?",
          lines: [`Day: ${d.date}`, `Sales: ${m(d.summary.salesMinor)}, refunds ${m(d.summary.refundsMinor)}`, `Cash expected: ${m(d.expectedCashMinor)}`, `Cash you counted: ${m(counted)}`, `Difference: ${m(counted - d.expectedCashMinor)}`, "Closed days cannot be edited; only the owner can reopen one."],
          target: `Store ${s.name}, day ${d.date}`,
          confirmLabel: "Close the day",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const d = await getDayStatus(env.db, env.ctx, s.id, input.date, env.now);
        if (input.cashCounted === undefined || input.cashCounted === "") return clarify("How much cash did you count in the till?");
        const counted = parsePrice(input.cashCounted, s, "counted cash");
        const row = await closeDay(env.db, env.ctx, s.id, { date: d.date, countedCashMinor: counted }, env.now);
        const m = (n: number) => formatMinor(n, s.currency ?? "INR");
        return {
          status: "done",
          summary: `${row.businessDate} is closed. Expected cash ${m(row.expectedCashMinor)}, counted ${m(row.countedCashMinor)}, difference ${m(row.varianceMinor)}.`,
          cards: [{ kind: "change", title: "Day closed", rows: [{ label: "Cash difference", before: m(row.expectedCashMinor), after: m(row.countedCashMinor) }], href: storeHref(s, `/day-close?date=${row.businessDate}`), hrefLabel: "Open day close" }],
          data: { date: row.businessDate, expectedCashMinor: row.expectedCashMinor, countedCashMinor: row.countedCashMinor, varianceMinor: row.varianceMinor },
          target: { type: "day_closing", id: row.id, storeId: s.id },
        };
      },
    }),
  ],
};
