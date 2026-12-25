/**
 * Blog post bodies: a small, safe markdown subset. Pure; no HTML is ever produced.
 *
 *   "# Heading" / "## Heading"  section / sub heading (both render below the page title)
 *   "- item" / "1. item"        bullet / numbered list (consecutive lines)
 *   "> quote"                   quotation
 *   blank line                  paragraph break
 *   **bold**, *italic*, [text](https://address)   inline; only http(s) links
 *
 * The parser returns plain data (blocks and inline tokens) that React renders as elements, so nothing in a body
 * can become markup. Raw HTML is also refused when a post is saved (`containsHtml`), so it is never stored.
 */
export type Inline = { t: "text"; text: string } | { t: "strong"; text: string } | { t: "em"; text: string } | { t: "link"; text: string; href: string };

export type BlogBlock =
  | { type: "h2" | "h3"; inline: Inline[] }
  | { type: "p"; inline: Inline[] }
  | { type: "quote"; inline: Inline[] }
  | { type: "ul" | "ol"; items: Inline[][] };

export const MAX_BLOG_BLOCKS = 600;
export const MAX_LINK_LENGTH = 500;

/** A tag-like sequence: "<b", "</p", "<!--", "<?xml". Plain "<" in prose (for example "a < b") is allowed. */
export function containsHtml(text: string): boolean {
  return /<\s*(?:[a-zA-Z]|\/\s*[a-zA-Z]|[!?])/.test(text);
}

function safeHref(raw: string): string | null {
  if (raw.length > MAX_LINK_LENGTH) return null;
  try {
    const u = new URL(raw);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const INLINE = /\*\*([^*\n]{1,300}?)\*\*|\*([^*\n]{1,300}?)\*|\[([^\]\n]{1,200}?)\]\(([^)\s]{1,500})\)/g;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const push = (text: string) => {
    if (text) out.push({ t: "text", text });
  };
  for (const m of src.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (m[1] !== undefined) {
      push(src.slice(last, at));
      out.push({ t: "strong", text: m[1] });
    } else if (m[2] !== undefined) {
      push(src.slice(last, at));
      out.push({ t: "em", text: m[2] });
    } else {
      const href = safeHref(m[4]!);
      push(src.slice(last, at));
      // An unsafe address (javascript:, data:, ...) is shown as plain text, never as a link.
      if (href) out.push({ t: "link", text: m[3]!, href });
      else push(m[0]);
    }
    last = at + m[0].length;
  }
  push(src.slice(last));
  return out;
}

export function parseBlogBody(body: string): BlogBlock[] {
  const blocks: BlogBlock[] = [];
  let para: string[] = [];
  let quote: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ type: "p", inline: parseInline(para.join(" ")) });
    if (quote.length) blocks.push({ type: "quote", inline: parseInline(quote.join(" ")) });
    if (list) blocks.push({ type: list.kind, items: list.items.map(parseInline) });
    para = [];
    quote = [];
    list = null;
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    if (blocks.length >= MAX_BLOG_BLOCKS) break;
    const line = raw.trim();
    let m: RegExpExecArray | null;
    if (line === "") flush();
    else if ((m = /^(#{1,2})\s+(.+)$/.exec(line))) {
      flush();
      blocks.push({ type: m[1] === "#" ? "h2" : "h3", inline: parseInline(m[2]!.trim()) });
    } else if ((m = /^[-*]\s+(.+)$/.exec(line))) {
      if (list?.kind !== "ul") flush();
      list ??= { kind: "ul", items: [] };
      list.items.push(m[1]!.trim());
    } else if ((m = /^\d{1,3}[.)]\s+(.+)$/.exec(line))) {
      if (list?.kind !== "ol") flush();
      list ??= { kind: "ol", items: [] };
      list.items.push(m[1]!.trim());
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      if (!quote.length) flush();
      quote.push(m[1]!.trim());
    } else {
      if (list || quote.length) flush();
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** Plain text of a body (no markers): used for excerpts, reading time and JSON-LD. */
export function blogPlainText(body: string): string {
  const inlineText = (xs: Inline[]) => xs.map((x) => x.text).join("");
  return parseBlogBody(body)
    .map((b) => ("items" in b ? b.items.map(inlineText).join(" ") : inlineText(b.inline)))
    .join(" ");
}

export function readingMinutes(body: string): number {
  const words = blogPlainText(body).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** Turns a title into a post address. Empty input gives "". */
export function blogSlugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const BLOG_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
