import { describe, expect, it } from "vitest";
import { emailTemplates } from "@/server/email/templates";
import { buyerPhoneSchema } from "@/server/modules/buyer-auth";
import type { Role } from "@/server/db/schema";
import { actions, authorize, can } from "@/server/tenancy/permissions";
import { parseMajorToMinor } from "@/lib/money";

const ROLES: Role[] = ["owner", "admin", "manager", "staff", "analyst"];

describe("permission matrix: customers and reviews", () => {
  it("customers.read: everyone who handles orders, not analysts", () => {
    expect(actions).toContain("customers.read");
    expect(ROLES.filter((r) => can(r, "customers.read"))).toEqual(["owner", "admin", "manager", "staff"]);
  });
  it("reviews.moderate: owner, admin and manager only", () => {
    expect(actions).toContain("reviews.moderate");
    expect(ROLES.filter((r) => can(r, "reviews.moderate"))).toEqual(["owner", "admin", "manager"]);
    const ctx = (role: Role) => ({ tenantId: "t", userId: "u", role }) as Parameters<typeof authorize>[0];
    expect(() => authorize(ctx("staff"), "reviews.moderate")).toThrow();
    expect(() => authorize(ctx("analyst"), "customers.read")).toThrow();
    expect(() => authorize(ctx("manager"), "reviews.moderate")).not.toThrow();
  });
});

describe("buyer email templates", () => {
  it("render plain text with the store name, mark link variables secret, and refuse unsafe input", () => {
    const v = emailTemplates.buyer_email_verify;
    const ok = v.vars.parse({ recipientName: "Asha", storeName: "Aurora Goods", verifyUrl: "https://aurora.example.test/account/verify/abc" });
    const mail = v.render(ok);
    expect(mail.subject).toBe("Confirm your email for Aurora Goods");
    expect(mail.text).toContain("https://aurora.example.test/account/verify/abc");
    expect(mail.text).toContain("enter your password");
    expect(v.secretVariables).toEqual(["verifyUrl"]);
    expect(emailTemplates.buyer_password_reset.secretVariables).toEqual(["resetUrl"]);
    expect(v.vars.safeParse({ recipientName: "A\nBcc: x@y.z", storeName: "S", verifyUrl: "https://a.test/x" }).success).toBe(false);
    expect(v.vars.safeParse({ recipientName: "A", storeName: "S", verifyUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(v.vars.safeParse({ recipientName: "A", storeName: "S", verifyUrl: "https://a.test/x", extra: 1 }).success).toBe(false);
    const exists = emailTemplates.buyer_account_exists;
    const text = exists.render(exists.vars.parse({ recipientName: "Asha", storeName: "Aurora Goods", signInUrl: "https://a.test/account/login" })).text;
    expect(text).toContain("https://a.test/account/login");
    expect(emailTemplates.buyer_password_changed.render(emailTemplates.buyer_password_changed.vars.parse({ recipientName: "Asha", storeName: "Aurora Goods" })).text).toContain("Aurora Goods");
  });
});

describe("buyer input helpers", () => {
  it("phone: optional, normalised, 7 to 15 digits", () => {
    expect(buyerPhoneSchema.parse("")).toBeUndefined();
    expect(buyerPhoneSchema.parse(" +91 (98765) 432-10 ")).toBe("+919876543210");
    expect(buyerPhoneSchema.safeParse("12345").success).toBe(false);
    expect(buyerPhoneSchema.safeParse("call me").success).toBe(false);
  });
  it("price filter input: only plain non-negative amounts in the store currency are accepted", () => {
    expect(parseMajorToMinor("199.50", "INR")).toBe(19950);
    expect(parseMajorToMinor("1,299", "INR")).toBe(129900);
    for (const bad of ["-5", "abc", "1e3", "5 OR 1=1", "1.999", ""]) expect(parseMajorToMinor(bad, "INR")).toBeNull();
  });
});
