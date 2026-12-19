/**
 * CTA destination validation. Only an internal path ("/shop", "/products/kurta?variant=x") or an https URL
 * is accepted. Everything else (javascript:, data:, http:, //host, backslashes, credentials) is refused.
 */
export const LINK_MAX = 300;
const INTERNAL = /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@%/?#]*$/;

export type LinkCheck = { ok: true; href: string; external: boolean } | { ok: false; message: string };

export function checkLink(input: string): LinkCheck {
  const href = input.trim();
  if (href.length === 0) return { ok: false, message: "Enter a destination." };
  if (href.length > LINK_MAX) return { ok: false, message: `A destination can be at most ${LINK_MAX} characters.` };
  if (/[\u0000-\u0020\u007f\\<>"`]/.test(href)) return { ok: false, message: "A destination cannot contain spaces or special characters." };
  if (href.startsWith("/")) {
    if (!INTERNAL.test(href)) return { ok: false, message: "Use a path on your store such as /shop, or a full https:// address." };
    return { ok: true, href, external: false };
  }
  if (/^https:\/\//i.test(href)) {
    let u: URL;
    try {
      u = new URL(href);
    } catch {
      return { ok: false, message: "That web address is not valid." };
    }
    if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password) return { ok: false, message: "Use a plain https:// address without a login in it." };
    return { ok: true, href: u.toString(), external: true };
  }
  return { ok: false, message: "Use a path on your store such as /shop, or a full https:// address. Other kinds of links are not allowed." };
}

export type InternalTarget =
  | { kind: "home" }
  | { kind: "shop"; category: string | null }
  | { kind: "cart" }
  | { kind: "product"; slug: string }
  | { kind: "page"; slug: string };

/**
 * Store-internal destinations a button may point to. Anything else is refused, so a button can never point at
 * a route that does not exist. Existence of the product, page or category is checked against the database on save.
 */
export function internalTarget(href: string): InternalTarget | null {
  if (!href.startsWith("/")) return null;
  if (href === "/") return { kind: "home" };
  if (href === "/cart") return { kind: "cart" };
  if (href === "/shop") return { kind: "shop", category: null };
  const cat = /^\/shop\?category=([a-z0-9][a-z0-9-]{0,79})$/.exec(href);
  if (cat) return { kind: "shop", category: cat[1]! };
  const prod = /^\/products\/([a-z0-9][a-z0-9-]{0,79})$/.exec(href);
  if (prod) return { kind: "product", slug: prod[1]! };
  const page = /^\/pages\/([a-z0-9][a-z0-9-]{0,79})$/.exec(href);
  if (page) return { kind: "page", slug: page[1]! };
  return null;
}
