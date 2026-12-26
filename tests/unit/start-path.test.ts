import { describe, expect, it } from "vitest";
import { parseStartPath, startDestination, withStartPath } from "@/lib/start-path";

describe("chosen journey carried through sign-up and sign-in", () => {
  it("accepts only the two known journeys", () => {
    expect(parseStartPath("create")).toBe("create");
    expect(parseStartPath("connect")).toBe("connect");
    for (const bad of [undefined, null, "", "CREATE", "../settings", "https://evil.example", ["create"]]) expect(parseStartPath(bad)).toBeNull();
  });
  it("opens the chosen form, otherwise the usual page", () => {
    expect(startDestination("create", "/app")).toBe("/app/onboarding/create");
    expect(startDestination("connect", "/app/onboarding")).toBe("/app/onboarding/connect");
    expect(startDestination(null, "/app")).toBe("/app");
    expect(withStartPath("/login", "connect")).toBe("/login?path=connect");
    expect(withStartPath("/signup", null)).toBe("/signup");
  });
});
