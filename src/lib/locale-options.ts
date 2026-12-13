/** Curated options for store setup. Validation uses the platform's Intl data. */
export const countryOptions: { code: string; name: string; currency: string; timezone: string }[] = [
  { code: "IN", name: "India", currency: "INR", timezone: "Asia/Kolkata" },
  { code: "AE", name: "United Arab Emirates", currency: "AED", timezone: "Asia/Dubai" },
  { code: "AU", name: "Australia", currency: "AUD", timezone: "Australia/Sydney" },
  { code: "CA", name: "Canada", currency: "CAD", timezone: "America/Toronto" },
  { code: "DE", name: "Germany", currency: "EUR", timezone: "Europe/Berlin" },
  { code: "FR", name: "France", currency: "EUR", timezone: "Europe/Paris" },
  { code: "GB", name: "United Kingdom", currency: "GBP", timezone: "Europe/London" },
  { code: "ID", name: "Indonesia", currency: "IDR", timezone: "Asia/Jakarta" },
  { code: "LK", name: "Sri Lanka", currency: "LKR", timezone: "Asia/Colombo" },
  { code: "MY", name: "Malaysia", currency: "MYR", timezone: "Asia/Kuala_Lumpur" },
  { code: "NL", name: "Netherlands", currency: "EUR", timezone: "Europe/Amsterdam" },
  { code: "NZ", name: "New Zealand", currency: "NZD", timezone: "Pacific/Auckland" },
  { code: "QA", name: "Qatar", currency: "QAR", timezone: "Asia/Qatar" },
  { code: "SA", name: "Saudi Arabia", currency: "SAR", timezone: "Asia/Riyadh" },
  { code: "SG", name: "Singapore", currency: "SGD", timezone: "Asia/Singapore" },
  { code: "US", name: "United States", currency: "USD", timezone: "America/New_York" },
];

export const currencyOptions = Array.from(new Set(countryOptions.map((c) => c.currency))).sort();

export function isSupportedCurrency(code: string): boolean {
  try {
    return (Intl.supportedValuesOf("currency") as string[]).includes(code);
  } catch {
    return /^[A-Z]{3}$/.test(code);
  }
}

export function isSupportedTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isSupportedCountry(code: string): boolean {
  return countryOptions.some((c) => c.code === code);
}

export const timezoneOptions: string[] = (() => {
  // Country presets must always be selectable: Intl lists canonical zone ids only
  // (e.g. it omits "Asia/Kolkata"), which made the select silently fall back to its first entry.
  const presets = countryOptions.map((c) => c.timezone);
  try {
    return Array.from(new Set([...presets, ...(Intl.supportedValuesOf("timeZone") as string[])])).sort();
  } catch {
    return Array.from(new Set(presets)).sort();
  }
})();
