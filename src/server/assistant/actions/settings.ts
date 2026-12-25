import { z } from "zod";
import { confirmShippingTaxReview, getCommerceReview } from "@/server/modules/commerce-review";
import { getCommerceSettings, updateCommerceSettings } from "@/server/modules/order-settings";
import { listShippingZones } from "@/server/modules/shipping";
import { defineAction, type ActionModule } from "../types";
import { clarify, money, parsePrice, resolveNativeStore, storeHref } from "./helpers";

const store = z.string().trim().max(80).optional().describe("Store name. Omit to use the store the merchant is working in.");
const onOff = (b: boolean) => (b ? "On" : "Off");
const pct = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

function parseTax(percent: number): number {
  const bp = Math.round(percent * 100);
  if (!Number.isFinite(bp) || bp < 0 || bp > 10_000) return clarify("The tax rate must be between 0 and 100 percent.");
  return bp;
}

export const settingsActions: ActionModule = {
  module: "settings",
  actions: [
    defineAction({
      name: "settings.read",
      title: "Reading checkout settings",
      description: "Shows checkout settings: cash on delivery, shipping fee, tax rate and whether shipping and tax were reviewed.",
      input: z.object({ store }),
      permission: "orders.read",
      risk: "read",
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const c = await getCommerceSettings(env.db, env.ctx, s.id);
        const review = await getCommerceReview(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `Here are the checkout settings of ${s.name}.`,
          cards: [
            {
              kind: "facts",
              title: "Checkout settings",
              rows: [
                { label: "Cash on delivery", value: onOff(c.codEnabled) },
                { label: "Online payment", value: c.onlinePaymentEnabled ? "On" : "Off (no payment provider connected)" },
                { label: "Shipping fee", value: money(c.shippingFlatMinor, s) },
                { label: "Free shipping over", value: c.freeShippingOverMinor === null ? "Off" : money(c.freeShippingOverMinor, s) },
                { label: "Tax rate", value: `${pct(c.taxRateBp)}${c.taxInclusive ? " (included in prices)" : ""}` },
                { label: "Shipping and tax reviewed", value: review?.shippingTaxReviewedAt ? "Yes" : "Not yet" },
              ],
              href: storeHref(s, "/settings"),
              hrefLabel: "Open checkout settings",
            },
          ],
          data: { codEnabled: c.codEnabled, shippingFlatMinor: c.shippingFlatMinor, taxRateBp: c.taxRateBp, reviewed: Boolean(review?.shippingTaxReviewedAt) },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "settings.update",
      title: "Updating checkout settings",
      description: "Turns cash on delivery on or off, sets the flat shipping fee, or sets the tax rate in percent. These change what every buyer pays, so the merchant confirms first.",
      input: z
        .object({
          codEnabled: z.boolean().optional(),
          shippingFee: z.union([z.string().trim().min(1).max(20), z.number().nonnegative()]).optional(),
          taxRatePercent: z.number().min(0).max(100).optional(),
          store,
        })
        .refine((v) => v.codEnabled !== undefined || v.shippingFee !== undefined || v.taxRatePercent !== undefined, "Say what to change: cash on delivery, shipping fee or tax rate."),
      permission: "store.update",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const c = await getCommerceSettings(env.db, env.ctx, s.id);
        const lines: string[] = [];
        if (input.codEnabled !== undefined) lines.push(`Cash on delivery: ${onOff(c.codEnabled)} → ${onOff(input.codEnabled)}`);
        if (input.shippingFee !== undefined) lines.push(`Shipping fee: ${money(c.shippingFlatMinor, s)} → ${money(parsePrice(input.shippingFee, s, "shipping fee"), s)}`);
        if (input.taxRatePercent !== undefined) lines.push(`Tax rate: ${pct(c.taxRateBp)} → ${pct(parseTax(input.taxRatePercent))}`);
        lines.push("This applies to every new order from now on.");
        return { title: "Change checkout settings?", lines, target: `Checkout of ${s.name}`, confirmLabel: "Save changes", danger: false };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const before = await getCommerceSettings(env.db, env.ctx, s.id);
        const after = await updateCommerceSettings(env.db, env.ctx, s.id, {
          ...(input.codEnabled !== undefined && { codEnabled: input.codEnabled }),
          ...(input.shippingFee !== undefined && { shippingFlatMinor: parsePrice(input.shippingFee, s, "shipping fee") }),
          ...(input.taxRatePercent !== undefined && { taxRateBp: parseTax(input.taxRatePercent) }),
        });
        const rows = [
          ...(input.codEnabled !== undefined ? [{ label: "Cash on delivery", before: onOff(before.codEnabled), after: onOff(after.codEnabled) }] : []),
          ...(input.shippingFee !== undefined ? [{ label: "Shipping fee", before: money(before.shippingFlatMinor, s), after: money(after.shippingFlatMinor, s) }] : []),
          ...(input.taxRatePercent !== undefined ? [{ label: "Tax rate", before: pct(before.taxRateBp), after: pct(after.taxRateBp) }] : []),
        ];
        // With delivery zones set up, buyers are charged by zone rates, not this flat fee: say so instead of implying it applies.
        const usesZones = input.shippingFee !== undefined && (await listShippingZones(env.db, env.ctx, s.id)).length > 0;
        return {
          status: "done",
          summary: `Done — ${rows.map((r) => `${r.label.toLowerCase()} is now ${r.after.toLowerCase()}`).join("; ")}.${usesZones ? " Note: this store has delivery zones, so buyers are charged the zone rates; the flat fee is only used when no zone is set up." : ""}`,
          cards: [{ kind: "change", title: "Checkout settings saved", rows, href: storeHref(s, "/settings"), hrefLabel: "Open checkout settings" }],
          data: { codEnabled: after.codEnabled, shippingFlatMinor: after.shippingFlatMinor, taxRateBp: after.taxRateBp },
          target: { type: "store", id: s.id, storeId: s.id },
        };
      },
    }),
    defineAction({
      name: "settings.confirm_shipping_tax_review",
      title: "Recording your review",
      description: "Records that the merchant has reviewed the shipping fee and tax rate (a required step before publishing).",
      input: z.object({ store }),
      permission: "store.update",
      risk: "write",
      confirm: true,
      async preview(env, input) {
        const s = await resolveNativeStore(env, input.store);
        const c = await getCommerceSettings(env.db, env.ctx, s.id);
        return {
          title: "Confirm you reviewed shipping and tax?",
          lines: [`Shipping fee: ${money(c.shippingFlatMinor, s)}`, `Tax rate: ${pct(c.taxRateBp)}${c.taxInclusive ? " (included in prices)" : ""}`, "By confirming you say these values are right for your business. I cannot check tax rules for you."],
          target: `Checkout of ${s.name}`,
          confirmLabel: "I reviewed them",
          danger: false,
        };
      },
      async execute(env, input) {
        const s = await resolveNativeStore(env, input.store);
        await confirmShippingTaxReview(env.db, env.ctx, s.id);
        return {
          status: "done",
          summary: `Done — shipping and tax are marked as reviewed for ${s.name}.`,
          cards: [{ kind: "link", title: "Shipping and tax reviewed", href: storeHref(s), label: "Open setup checklist" }],
          data: { reviewed: true },
          target: { type: "store", id: s.id, storeId: s.id },
          suggestions: ["Is my store ready to publish?"],
        };
      },
    }),
  ],
};
