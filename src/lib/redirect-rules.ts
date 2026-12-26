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
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("//")) return { ok: false, error: `The ${label} path must be a page on your own store such as /old-page. Other websites are not allowed.` };
  if (!v.startsWith("/")) return { ok: false, error: `The ${label} path must start with “/”.` };
  if (v.includes("#")) return { ok: false, error: `Remove the “#” part from the ${label} path.` };
  return { ok: true, path: v };
}

/** Characters that are invisible, reorder text or act as whitespace once decoded: never accepted in a path. */
const UNSAFE_DECODED = /[\u0000-\u001f\u007f-\u009f\s\u00ad\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\u3164\ufeff]/;
const decoder = new TextDecoder("utf-8", { fatal: true });

/**
 * Canonical path text. ONE form for every spelling of a path: valid UTF-8 percent-escapes of non-ASCII characters are
 * decoded to Unicode (NFC), raw Unicode stays Unicode, unreserved ASCII escapes are decoded and every other escape is
 * kept with upper-case hex. A malformed escape ("/%", "/%zz") or invalid UTF-8 ("/%FF") is refused.
 */
function canonicalPathText(p: string, label: string): PathCheck {
  const bad = (what: string): PathCheck => ({ ok: false, error: `The ${label} path ${what}` });
  if (!p.isWellFormed()) return bad("contains an invalid character.");
  if (/%(?![0-9a-fA-F]{2})/.test(p)) return bad("has a broken “%” escape. Use the page address as shown in your browser.");
  let out = "";
  for (let i = 0; i < p.length; ) {
    if (p[i] !== "%") {
      out += p[i];
      i += 1;
      continue;
    }
    const bytes: number[] = [];
    while (p[i] === "%") {
      bytes.push(parseInt(p.slice(i + 1, i + 3), 16));
      i += 3;
    }
    for (let k = 0; k < bytes.length; ) {
      const b = bytes[k]!;
      if (b < 0x80) {
        const ch = String.fromCharCode(b);
        out += /[A-Za-z0-9\-._~]/.test(ch) ? ch : `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
        k += 1;
        continue;
      }
      let end = k;
      while (end < bytes.length && bytes[end]! >= 0x80) end += 1;
      try {
        out += decoder.decode(Uint8Array.from(bytes.slice(k, end)));
      } catch {
        return bad("has an invalid “%” escape sequence.");
      }
      k = end;
    }
  }
  out = out.normalize("NFC");
  if (UNSAFE_DECODED.test(out)) return bad("cannot contain hidden, direction or space characters.");
  return { ok: true, path: out };
}

/**
 * ONE normaliser for both sides of a redirect (and for the request path at lookup), so the loop check and the match
 * compare like with like: canonical text (see `canonicalPathText`), repeated slashes collapsed, trailing slash stripped
 * (before any query), the PATH lowercased (the query is kept as typed). Dot segments ("/./", "/../", also when
 * percent-encoded) are refused: they would hide a loop behind a browser-side rewrite.
 */
function normalizePath(path: string, label: string): PathCheck {
  const q = path.indexOf("?");
  const rawPath = q === -1 ? path : path.slice(0, q);
  const query = q === -1 ? "" : path.slice(q + 1);
  const c = canonicalPathText(rawPath, label);
  if (!c.ok) return c;
  let p = c.path.replace(/\/{2,}/g, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  p = p.toLowerCase().replace(/%[0-9a-f]{2}/g, (m) => m.toUpperCase()).normalize("NFC");
  if (p.split("/").some((seg) => seg === "." || seg === "..")) return { ok: false, error: `The ${label} path cannot contain “.” or “..” parts.` };
  return { ok: true, path: query ? `${p}?${query}` : p };
}

/** A stored (canonical, possibly Unicode) path made safe for a Location header: non-ASCII characters are percent-encoded. */
export function toLocationPath(path: string): string {
  return path.replace(/[^\x00-\x7f]+/g, (m) => encodeURIComponent(m));
}

/** Source path: path only (no query), no trailing slash except "/". */
export function normalizeFromPath(raw: string): PathCheck {
  const c = basicPath(raw, "old");
  if (!c.ok) return c;
  if (c.path.includes("?")) return { ok: false, error: "The old path cannot contain a “?” query." };
  const n = normalizePath(c.path, "old");
  if (!n.ok) return n;
  if (n.path === "/") return { ok: false, error: "The home page cannot be redirected." };
  if (PROTECTED_PREFIXES.some((x) => n.path === x || n.path.startsWith(`${x}/`))) {
    return { ok: false, error: "Cart, checkout, order and system paths cannot be redirected." };
  }
  return n;
}

/** Target path may carry a query string. Same normaliser as the source. */
export function normalizeToPath(raw: string): PathCheck {
  const c = basicPath(raw, "new");
  if (!c.ok) return c;
  return normalizePath(c.path, "new");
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
