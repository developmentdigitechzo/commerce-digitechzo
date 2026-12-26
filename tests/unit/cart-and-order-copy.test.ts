import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/db/client", () => ({ getDb: async () => ({}) }));

import { MAX_CART_LINES, MAX_CART_QUANTITY, parseCart } from "@/lib/cart-storage";
import { headlineFor } from "@/components/storefront/commerce/order-view";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("browser cart parsing never trusts storage", () => {
  it("keeps only valid variant ids and whole quantities, merges nothing, caps size", () => {
    expect(parseCart("")).toEqual([]);
    expect(parseCart("not json")).toEqual([]);
    expect(parseCart('{"a":1}')).toEqual([]);
    const lines = parseCart(
      JSON.stringify([
        { variantId: id(1), quantity: 2, unitPriceMinor: 1, name: "tampered" },
        { variantId: id(1), quantity: 5 }, // duplicate dropped
        { variantId: "nope", quantity: 1 },
        { variantId: id(2), quantity: 0 },
        { variantId: id(3), quantity: 1.5 },
        { variantId: id(4), quantity: 999 },
        null,
        "x",
      ]),
    );
    // Prices and names from storage are never carried: a line is exactly { variantId, quantity }.
    expect(lines).toEqual([
      { variantId: id(1), quantity: 2 },
      { variantId: id(4), quantity: MAX_CART_QUANTITY },
    ]);
    const many = parseCart(JSON.stringify(Array.from({ length: 80 }, (_, i) => ({ variantId: id(i + 1), quantity: 1 }))));
    expect(many).toHaveLength(MAX_CART_LINES);
  });
});

describe("order confirmation wording comes from persisted state", () => {
  const h = (status: string, paymentMethod: "cod" | "online", paymentStatus: string) =>
    headlineFor({ status: status as never, paymentMethod, paymentStatus: paymentStatus as never });

  it("cash on delivery: placed, pay on delivery, nothing claimed as paid", () => {
    const r = h("placed", "cod", "pay_on_delivery");
    expect(r.title).toBe("Order placed, pay on delivery");
    expect(`${r.title} ${r.body}`).not.toMatch(/paid|received|confirmed/i);
    expect(h("delivered", "cod", "paid").title).toBe("Cash received");
  });

  it("cash on delivery: delivered and refunded orders never say nothing has been charged", () => {
    expect(h("delivered", "cod", "pay_on_delivery").title).toBe("Order delivered");
    for (const m of ["cod", "online"] as const) {
      const r = h("delivered", m, "refunded");
      expect(r.title).toBe("Refund recorded");
      expect(r.body).not.toMatch(/nothing has been charged|pay on delivery/i);
    }
  });

  it("online: awaiting payment until confirmed; failed and cancelled are explicit", () => {
    const pending = h("placed", "online", "awaiting_payment");
    expect(pending.title).toBe("Awaiting payment");
    expect(`${pending.title} ${pending.body}`).not.toMatch(/payment confirmed|received/i);
    expect(h("placed", "online", "paid").title).toBe("Payment confirmed");
    expect(h("cancelled", "online", "failed").title).toBe("This order was cancelled");
    expect(h("placed", "online", "failed").title).toBe("Payment failed");
  });
});
