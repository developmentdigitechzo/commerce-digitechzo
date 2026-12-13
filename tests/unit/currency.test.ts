import { describe, expect, it } from "vitest";
import { currencyForCountry, resolveVisitorCurrency } from "@/lib/locale/currency";

const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

describe("visitor currency", () => {
  it("India shows INR, others show their own currency", () => {
    expect(resolveVisitorCurrency(h({ "cf-ipcountry": "IN" })).currency).toBe("INR");
    expect(resolveVisitorCurrency(h({ "cf-ipcountry": "GB" })).currency).toBe("GBP");
    expect(resolveVisitorCurrency(h({ "x-vercel-ip-country": "de" })).currency).toBe("EUR");
    expect(resolveVisitorCurrency(h({ "cf-ipcountry": "AE" })).currency).toBe("AED");
  });
  it("an explicit choice beats the country hint", () => {
    const r = resolveVisitorCurrency({ ...h({ "cf-ipcountry": "IN" }), cookie: "usd" });
    expect(r).toMatchObject({ currency: "USD", source: "choice" });
  });
  it("ignores an unsupported cookie or country and falls back to the language region", () => {
    expect(resolveVisitorCurrency({ ...h({ "cf-ipcountry": "ZZ", "accept-language": "ta-IN,en;q=0.8" }), cookie: "XXX" })).toMatchObject({
      currency: "INR",
      source: "language",
    });
  });
  it("falls back to USD and says so when nothing can be detected", () => {
    expect(resolveVisitorCurrency(h({}))).toMatchObject({ currency: "USD", source: "fallback", country: null });
    expect(resolveVisitorCurrency(h({ "accept-language": "en" })).source).toBe("fallback");
  });
  it("country lookup is safe for junk", () => {
    expect(currencyForCountry(null)).toBeNull();
    expect(currencyForCountry("__proto__")).toBeNull();
    expect(currencyForCountry("")).toBeNull();
  });
});
