/**
 * Visitor currency resolution (display only).
 *
 * Priority: explicit choice (cookie) > country hint from the edge/CDN > Accept-Language region > fallback.
 * A country header is only a HINT: it is spoofable and hosting is not decided yet, so nothing
 * security- or payment-relevant may depend on it. The visitor can always override it.
 */
import { countryOptions } from "@/lib/locale-options";

export const CURRENCY_COOKIE = "dtz_currency";
export const FALLBACK_CURRENCY = "USD";

/** Country (ISO-3166 alpha-2) → ISO-4217 currency, for the markets the platform lists today. */
const COUNTRY_CURRENCY: Record<string, string> = Object.fromEntries(countryOptions.map((c) => [c.code, c.currency]));

/** Currencies a visitor may pick in the selector (must have a country above). */
export const selectableCurrencies: string[] = Array.from(new Set(countryOptions.map((c) => c.currency))).sort();

const COUNTRY_HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code"];

export type CurrencySource = "choice" | "country" | "language" | "fallback";
export interface VisitorCurrency {
  currency: string;
  country: string | null;
  source: CurrencySource;
}

export function currencyForCountry(code: string | null | undefined): string | null {
  if (!code) return null;
  return COUNTRY_CURRENCY[code.trim().toUpperCase()] ?? null;
}

export function isSelectableCurrency(code: string | null | undefined): code is string {
  return !!code && selectableCurrencies.includes(code);
}

/**
 * Picks the best supported region from Accept-Language: honours q-weights (highest first) and accepts
 * "en-IN", "en_IN" and script forms such as "ms-Latn-MY". Unsupported regions are skipped.
 */
function regionFromAcceptLanguage(value: string | null | undefined): string | null {
  if (!value) return null;
  const candidates: { region: string; q: number; order: number }[] = [];
  value
    .split(",")
    .slice(0, 12)
    .forEach((part, order) => {
      const [rawTag, ...params] = part.split(";");
      const tag = rawTag?.trim();
      const m = tag ? /^[a-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})$/.exec(tag) : null;
      if (!m?.[1]) return;
      const qParam = params.map((p) => /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p)?.[1]).find(Boolean);
      const q = qParam === undefined ? 1 : Number(qParam);
      if (!Number.isFinite(q) || q <= 0) return;
      candidates.push({ region: m[1].toUpperCase(), q, order });
    });
  candidates.sort((x, y) => y.q - x.q || x.order - y.order);
  return candidates.find((c) => currencyForCountry(c.region))?.region ?? null;
}

export function resolveVisitorCurrency(input: {
  get: (name: string) => string | null | undefined;
  cookie?: string | null;
}): VisitorCurrency {
  const chosen = input.cookie?.trim().toUpperCase();
  if (isSelectableCurrency(chosen)) {
    return { currency: chosen, country: null, source: "choice" };
  }
  for (const h of COUNTRY_HEADERS) {
    const raw = input.get(h)?.trim().toUpperCase();
    const cur = currencyForCountry(raw);
    if (raw && cur) return { currency: cur, country: raw, source: "country" };
  }
  const region = regionFromAcceptLanguage(input.get("accept-language"));
  const byLang = currencyForCountry(region);
  if (region && byLang) return { currency: byLang, country: region, source: "language" };
  return { currency: FALLBACK_CURRENCY, country: null, source: "fallback" };
}
