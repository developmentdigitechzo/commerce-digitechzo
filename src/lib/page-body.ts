/**
 * Content pages are plain text with three light conventions, rendered as React elements (never as HTML):
 *   "# Heading"      -> section heading
 *   "## Subheading"  -> sub heading
 *   "- item"         -> bullet list (consecutive lines)
 * Anything else separated by a blank line is a paragraph. Links and HTML are not supported on purpose.
 */
export type PageBlock =
  | { type: "h2" | "h3"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] };

export const MAX_BLOCKS = 400;

export function parsePageBody(body: string): PageBlock[] {
  const blocks: PageBlock[] = [];
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push({ type: "p", text: para.join(" ") });
    para = [];
  };
  const flushList = () => {
    if (list.length) blocks.push({ type: "ul", items: list });
    list = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (blocks.length >= MAX_BLOCKS) break;
    if (line === "") {
      flushPara();
      flushList();
    } else if (line.startsWith("## ")) {
      flushPara();
      flushList();
      blocks.push({ type: "h3", text: line.slice(3).trim() });
    } else if (line.startsWith("# ")) {
      flushPara();
      flushList();
      blocks.push({ type: "h2", text: line.slice(2).trim() });
    } else if (line.startsWith("- ")) {
      flushPara();
      list.push(line.slice(2).trim());
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

/** First paragraph, trimmed to `max` characters (used for the About teaser and meta descriptions). */
export function firstParagraph(body: string, max = 220): string {
  const p = parsePageBody(body).find((b): b is Extract<PageBlock, { type: "p" }> => b.type === "p");
  if (!p) return "";
  const chars = Array.from(p.text);
  return chars.length <= max ? p.text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}
