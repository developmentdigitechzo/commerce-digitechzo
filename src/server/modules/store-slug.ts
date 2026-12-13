/**
 * Public store address (subdomain label). Rules: 3-40 chars, a-z 0-9 and single hyphens, no leading or
 * trailing hyphen, and never a reserved platform word. Slugs are globally unique (they are a hostname).
 */
export const RESERVED_SLUGS = new Set([
  "www", "app", "api", "admin", "dashboard", "login", "signup", "auth", "static", "assets", "cdn", "mail",
  "smtp", "status", "docs", "help", "support", "billing", "pay", "payments", "checkout", "store", "stores",
  "shop", "blog", "dev", "staging", "test", "demo", "digitechzo", "root", "system", "localhost", "platform",
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){1,38}[a-z0-9]$/;

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && !RESERVED_SLUGS.has(slug);
}

/** Turns a store name into a candidate slug. Always returns a valid, non-reserved value. */
export function slugify(name: string, suffix = ""): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/g, "");
  let candidate = suffix ? `${base || "store"}-${suffix}` : base;
  if (candidate.length < 3) candidate = `store-${candidate || suffix || "x"}`.replace(/-+$/g, "");
  if (RESERVED_SLUGS.has(candidate)) candidate = `${candidate}-store`;
  return candidate.slice(0, 40).replace(/-+$/g, "");
}
