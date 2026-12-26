/** People type "shop.example.com"; the address we store always carries a scheme. Anything unusable is left for validation to refuse. */
export function withScheme(value: string): string {
  return value && !/^[a-z][a-z0-9+.-]*:/i.test(value) ? `https://${value}` : value;
}

/** Parses without throwing. A host without a dot ("shop") is a typo, except for the local names used in development. */
export function parseSiteUrl(value: string): URL | null {
  if (!URL.canParse(value)) return null;
  const u = new URL(value);
  return u.hostname.includes(".") || u.hostname === "localhost" ? u : null;
}
