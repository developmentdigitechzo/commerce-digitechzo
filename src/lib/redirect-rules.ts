/**
 * Redirect validation (pure). Redirects stay inside one store: paths only, never another host.
 * Loops are rejected and the longest chain through a redirect may not exceed MAX_CHAIN hops.
 */
export const MAX_REDIRECTS_PER_STORE = 500;
export const MAX_CHAIN = 3;
const MAX_PATH_LENGTH = 2000;

export interface RedirectEdge {
  fromPath: string;
  toPath: string;
}

export type PathCheck = { ok: true; path: string } | { ok: false; error: string };

/** Paths that must never be redirect sources: they would break browsing or checkout. */
const PROTECTED_PREFIXES = ["/cart", "/checkout", "/order", "/api", "/_next", "/sitemap.xml", "/robots.txt"];

function basicPath(raw: string, label: string): PathCheck {
  const v = String(raw ?? "").trim();
  if (!v) return { ok: false, error: `Enter the ${label} path.` };
  if (v.length > MAX_PATH_LENGTH) return { ok: false, error: `The ${label} path is too long.` };
  if (/[\u0000-\u001f\u007f\s\\]/.test(v)) return { ok: false, error: `The ${label} path cannot contain spaces, backslashes or control characters.` };
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("//")) return { ok: false, error: `The ${label} must be a path on your own store such as /old-page. Other websites are not allowed.` };
  if (!v.startsWith("/")) return { ok: false, error: `The ${label} path must start with “/”.` };
  if (v.includes("#")) return { ok: false, error: `Remove the “#” part from the ${label} path.` };
  return { ok: true, path: v };
}

/** Source path: path only (no query), no trailing slash except "/", lowercase-insensitive match is not applied. */
export function normalizeFromPath(raw: string): PathCheck {
  const c = basicPath(raw, "old");
  if (!c.ok) return c;
  if (c.path.includes("?")) return { ok: false, error: "The old path cannot contain a “?” query." };
  let p = c.path.replace(/\/{2,}/g, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  if (p === "/") return { ok: false, error: "The home page cannot be redirected." };
  const lower = p.toLowerCase();
  if (PROTECTED_PREFIXES.some((x) => lower === x || lower.startsWith(`${x}/`))) {
    return { ok: false, error: "Cart, checkout, order and system paths cannot be redirected." };
  }
  return { ok: true, path: p };
}

/** Target path may carry a query string. */
export function normalizeToPath(raw: string): PathCheck {
  const c = basicPath(raw, "new");
  if (!c.ok) return c;
  let p = c.path.replace(/^\/{2,}/, "/");
  const q = p.indexOf("?");
  if (q === -1 && p.length > 1) p = p.replace(/\/+$/, "");
  return { ok: true, path: p };
}

const pathOnly = (p: string) => {
  const q = p.indexOf("?");
  return q === -1 ? p : p.slice(0, q);
};

/**
 * Validates adding (or replacing, matched by fromPath) `next` against the existing set.
 * Returns an error message, or null when acceptable.
 */
export function checkRedirectGraph(existing: RedirectEdge[], next: RedirectEdge): string | null {
  const others = existing.filter((e) => e.fromPath !== next.fromPath);
  if (others.length >= MAX_REDIRECTS_PER_STORE) return `A store can have at most ${MAX_REDIRECTS_PER_STORE} redirects.`;
  const nextTo = pathOnly(next.toPath);
  if (nextTo === next.fromPath) return "A redirect cannot point to itself.";

  const out = new Map<string, string>();
  const incoming = new Map<string, string[]>();
  for (const e of [...others, { fromPath: next.fromPath, toPath: next.toPath }]) {
    const to = pathOnly(e.toPath);
    out.set(e.fromPath, to);
    const list = incoming.get(to) ?? [];
    list.push(e.fromPath);
    incoming.set(to, list);
  }

  // Loop: following the new edge must never come back to its source.
  const seen = new Set<string>([next.fromPath]);
  let cur = nextTo;
  while (out.has(cur)) {
    if (seen.has(cur)) return "This redirect would create a loop.";
    seen.add(cur);
    cur = out.get(cur)!;
  }

  // Chain length through the new edge: hops before its source + 1 + hops after its target.
  let forward = 0;
  for (let at = nextTo, guard = 0; out.has(at) && guard < 1000; guard++) {
    forward += 1;
    at = out.get(at)!;
  }
  let back = 0;
  let frontier = [next.fromPath];
  const visited = new Set<string>([next.fromPath]);
  while (frontier.length > 0 && back < 1000) {
    const nextFrontier: string[] = [];
    for (const n of frontier) for (const src of incoming.get(n) ?? []) if (!visited.has(src)) (visited.add(src), nextFrontier.push(src));
    if (nextFrontier.length === 0) break;
    back += 1;
    frontier = nextFrontier;
  }
  if (back + 1 + forward > MAX_CHAIN) return `This would make a chain of more than ${MAX_CHAIN} redirects. Point the old path straight at the final page.`;
  return null;
}
