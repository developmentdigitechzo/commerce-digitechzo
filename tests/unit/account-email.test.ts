import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEmailProvider, devMailInboxEnabled, emailDeliveryState, resolveEmailProvider } from "@/server/email/provider";
import { emailTemplates, oneLine } from "@/server/email/templates";
import { backoffMs, deliveryLabel } from "@/server/modules/email-outbox";
import { assignableRoles } from "@/server/modules/team";
import { actions, authorize, can } from "@/server/tenancy/permissions";

afterEach(() => vi.unstubAllEnvs());

describe("fake email provider production guard", () => {
  it("is allowed outside production, refused in production unless ALLOW_FAKE_EMAIL=true", () => {
    expect(emailDeliveryState({ NODE_ENV: "development" })).toBe("fake");
    expect(emailDeliveryState({ NODE_ENV: "test" })).toBe("fake");
    expect(emailDeliveryState({ NODE_ENV: "production" })).toBe("not_configured");
    expect(emailDeliveryState({ NODE_ENV: "production", EMAIL_PROVIDER: "fake" })).toBe("not_configured");
    expect(emailDeliveryState({ NODE_ENV: "production", EMAIL_PROVIDER: "fake", ALLOW_FAKE_EMAIL: "true" })).toBe("fake");
    // ALLOW alone (no explicit provider) is not enough in production: nothing is silently faked.
    expect(emailDeliveryState({ NODE_ENV: "production", ALLOW_FAKE_EMAIL: "true" })).toBe("not_configured");
    // Unknown provider names are refused rather than guessed.
    expect(emailDeliveryState({ NODE_ENV: "development", EMAIL_PROVIDER: "sendgrid" })).toBe("not_configured");
  });

  it("the fake provider itself refuses to run in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_FAKE_EMAIL", "");
    const r = await new FakeEmailProvider().send({ to: "a@b.test", subject: "s", text: "t", templateId: "password_changed", outboxId: "o1" });
    expect(r).toMatchObject({ ok: false, kind: "not_configured" });
    expect(resolveEmailProvider().id).toBe("none");
    const none = await resolveEmailProvider().send({ to: "a@b.test", subject: "s", text: "t", templateId: "x", outboxId: "o" });
    expect(none).toMatchObject({ ok: false, kind: "not_configured" });
  });

  it("the developer inbox is off in production unless both switches are set", () => {
    expect(devMailInboxEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(devMailInboxEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(devMailInboxEnabled({ NODE_ENV: "production", ALLOW_DEV_MAIL_INBOX: "true" })).toBe(false);
    expect(devMailInboxEnabled({ NODE_ENV: "production", EMAIL_PROVIDER: "fake", ALLOW_FAKE_EMAIL: "true" })).toBe(false);
    expect(devMailInboxEnabled({ NODE_ENV: "production", EMAIL_PROVIDER: "fake", ALLOW_FAKE_EMAIL: "true", ALLOW_DEV_MAIL_INBOX: "true" })).toBe(true);
    // Without the fake provider there is nothing to show, whatever the flag says.
    expect(devMailInboxEnabled({ NODE_ENV: "development", EMAIL_PROVIDER: "other" })).toBe(false);
  });
});

describe("templates", () => {
  it("render plain text only and keep user text on one line", () => {
    const t = emailTemplates.team_invite;
    const v = t.vars.parse({ inviterName: "Asha <b>R</b>", organizationName: "Aurora", roleLabel: "Staff", acceptUrl: "https://app.example.test/invite/abc", expiresOn: "2026-01-01" });
    const out = t.render(v);
    expect(out.subject).not.toMatch(/[\r\n]/);
    expect(t.vars.safeParse({ ...v, organizationName: "A\r\nBcc: x" }).success).toBe(false);
    expect(t.vars.safeParse({ ...v, acceptUrl: "ftp://x" }).success).toBe(false);
    expect(t.vars.safeParse({ ...v, acceptUrl: "https://user:pw@x.test/" }).success).toBe(false);
    expect(t.secretVariables).toContain("acceptUrl");
  });

  it("oneLine makes stored names safe", () => {
    expect(oneLine("Asha\r\nBcc: x")).toBe("Asha Bcc: x");
    expect(oneLine("   ")).toBe("there");
    expect(oneLine("x".repeat(500)).length).toBe(120);
  });

  it("backoff doubles and is capped", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(30)).toBe(3_600_000);
  });

  it("delivery labels never claim more than happened", () => {
    expect(deliveryLabel("sent", "fake").text).toMatch(/not delivered/);
    expect(deliveryLabel("queued", null).text).toMatch(/waiting/);
    expect(deliveryLabel("sent", "real").text).not.toMatch(/delivered|opened/i);
    expect(deliveryLabel("needs_attention", null).tone).toBe("danger");
  });
});

describe("team permissions", () => {
  it("only owner and admin can read or manage the team", () => {
    for (const a of ["team.read", "team.manage"] as const) {
      expect(can("owner", a)).toBe(true);
      expect(can("admin", a)).toBe(true);
      for (const r of ["manager", "staff", "analyst"] as const) expect(can(r, a)).toBe(false);
    }
    expect(actions).toContain("team.read");
    expect(() => authorize({ userId: "u", tenantId: "t", role: "staff" }, "team.read")).toThrow();
  });

  it("assignable roles never exceed the caller's own", () => {
    expect(assignableRoles("owner")).toEqual(["owner", "admin", "manager", "staff", "analyst"]);
    expect(assignableRoles("admin")).toEqual(["manager", "staff", "analyst"]);
    for (const r of ["manager", "staff", "analyst"] as const) expect(assignableRoles(r)).toEqual([]);
  });
});
