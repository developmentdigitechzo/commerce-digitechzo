/**
 * Money helpers. Amounts are ALWAYS integer minor units (paise, cents…) in storage and
 * service code; decimal strings only exist at the form boundary and are parsed without floats.
 */

export function currencyExponent(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/** "199.50" (INR) -> 19950. Returns null for anything that is not a plain non-negative decimal within the currency's precision. */
export function parseMajorToMinor(input: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const trimmed = input.trim();
  // Commas are only accepted as proper thousands separators ("1,299" yes; "1,50" is ambiguous, so refused).
  if (trimmed.includes(",") && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)) return null;
  const s = trimmed.replace(/,/g, "");
  const m = /^(\d{1,9})(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = m[2] ?? "";
  if (frac.length > exp) return null;
  const minor = Number(m[1] + frac.padEnd(exp, "0"));
  return Number.isSafeInteger(minor) && minor <= 2_147_483_647 ? minor : null;
}

/** 19950 (INR) -> "199.50" (no grouping; for form inputs). */
export function minorToMajorString(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  if (exp === 0) return String(minor);
  const s = String(Math.abs(minor)).padStart(exp + 1, "0");
  return `${minor < 0 ? "-" : ""}${s.slice(0, -exp)}.${s.slice(-exp)}`;
}

/** Display formatting, e.g. "₹199.50". */
export function formatMinor(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: exp, maximumFractionDigits: exp }).format(
      Number(minorToMajorString(minor, currency)),
    );
  } catch {
    return `${minorToMajorString(minor, currency)} ${currency}`;
  }
}
