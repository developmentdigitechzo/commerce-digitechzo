/** People type "shop.example.com"; the address we store always carries a scheme. Anything unusable is left for validation to refuse. */
export function withScheme(value: string): string {
  const v = value.replace(/^\/\//, "");
  return v && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? `https://${v}` : v;
}

/** Parses without throwing. Refuses a user name or password in the address, and numbers or punctuation posing as a name. A host without a dot ("shop") is a typo, except for the local names used in development. */
export function parseSiteUrl(value: string): URL | null {
  if (!URL.canParse(value)) return null;
  const u = new URL(value);
  if (u.username || u.password) return null;
  if (u.hostname === "localhost" || (process.env.NODE_ENV !== "production" && u.hostname === "127.0.0.1")) return u;
  return /^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(u.hostname) ? u : null;
}
