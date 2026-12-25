import { describe, expect, it } from "vitest";
import { BLOG_SLUG_RE, blogPlainText, blogSlugify, containsHtml, parseBlogBody, parseInline, readingMinutes } from "@/lib/blog-body";
import { actions, authorize, can } from "@/server/tenancy/permissions";
import { buildTemplateBlogDraft, parseAiBlogDraft } from "@/server/modules/blog-draft";
import { articleJsonLd } from "@/components/storefront/blog-views";
import { jsonLdString } from "@/components/storefront/views";
import type { Role } from "@/server/db/schema";

describe("blog body parser (safe subset, never HTML)", () => {
  it("parses headings, lists, quotes and paragraphs", () => {
    const blocks = parseBlogBody("# Big\n\n## Small\nline one\nline two\n\n- a\n- b\n\n1. x\n2. y\n\n> wise words");
    expect(blocks.map((b) => b.type)).toEqual(["h2", "h3", "p", "ul", "ol", "quote"]);
    expect(blocks[2]).toMatchObject({ type: "p", inline: [{ t: "text", text: "line one line two" }] });
    expect(blocks[3]).toMatchObject({ type: "ul" });
  });

  it("parses inline bold, italic and http(s) links", () => {
    expect(parseInline("a **b** *c* [d](https://example.com/x?y=1)")).toEqual([
      { t: "text", text: "a " },
      { t: "strong", text: "b" },
      { t: "text", text: " " },
      { t: "em", text: "c" },
      { t: "text", text: " " },
      { t: "link", text: "d", href: "https://example.com/x?y=1" },
    ]);
  });

  it("never makes a link from javascript:, data:, vbscript: or credentialed addresses", () => {
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html;base64,PHNjcmlwdD4=", "vbscript:x", "https://user:pw@evil.test/", "//evil.test", "file:///etc/passwd"]) {
      const out = parseInline(`[click](${bad})`);
      expect(out.some((x) => x.t === "link"), bad).toBe(false);
    }
  });

  it("keeps XSS payloads as plain text tokens (React escapes them) and refuses them at save time", () => {
    const payloads = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg/onload=alert(1)>', '</p><iframe src="javascript:1">', '<!-- x -->', '<a href="javascript:1">x</a>'];
    for (const p of payloads) {
      expect(containsHtml(p), p).toBe(true);
      // Even if one reached the renderer, it is a text token, never markup.
      const blocks = parseBlogBody(p);
      expect(JSON.stringify(blocks)).not.toMatch(/"t":"link"/);
    }
    expect(containsHtml("5 < 10 and 10 > 5, a <3 b")).toBe(false);
    expect(containsHtml("Fish & chips")).toBe(false);
  });

  it("escapes < in JSON-LD so a script tag cannot be closed", () => {
    const ld = articleJsonLd({ url: "https://x.test/blog/a", storeName: "S</script><script>alert(1)</script>", description: "d", post: { slug: "a", title: "T</script>", excerpt: "", body: "", isDraft: false, seoTitle: "", seoDescription: "", publishedAt: new Date(0), updatedAt: new Date(0), cover: null } });
    expect(jsonLdString(ld)).not.toContain("</script>");
    expect(jsonLdString(ld)).toContain("BlogPosting");
  });

  it("bounds the number of blocks", () => {
    expect(parseBlogBody(Array.from({ length: 2000 }, (_, i) => `para ${i}`).join("\n\n")).length).toBeLessThanOrEqual(600);
  });

  it("plain text, reading time and slugs", () => {
    expect(blogPlainText("# Hi\n\n**bold** [l](https://a.test) - x")).toBe("Hi bold l - x");
    expect(readingMinutes("word ".repeat(450))).toBe(2);
    expect(blogSlugify("  Héllo, Wörld! 2026 ")).toBe("hello-world-2026");
    expect(blogSlugify("!!!")).toBe("");
    expect(BLOG_SLUG_RE.test("a-b-2")).toBe(true);
    expect(BLOG_SLUG_RE.test("a--b")).toBe(false);
    expect(BLOG_SLUG_RE.test("../x")).toBe(false);
  });
});

const ROLES: Role[] = ["owner", "admin", "manager", "staff", "analyst"];
describe("blog permissions", () => {
  const ctx = (role: Role) => ({ tenantId: "t", userId: "u", role }) as Parameters<typeof authorize>[0];
  it("blog.write: owner, admin, manager; blog.publish: owner, admin", () => {
    expect(actions).toContain("blog.write");
    expect(actions).toContain("blog.publish");
    expect(ROLES.filter((r) => can(r, "blog.write"))).toEqual(["owner", "admin", "manager"]);
    expect(ROLES.filter((r) => can(r, "blog.publish"))).toEqual(["owner", "admin"]);
    expect(() => authorize(ctx("staff"), "blog.write")).toThrow();
    expect(() => authorize(ctx("analyst"), "blog.write")).toThrow();
    expect(() => authorize(ctx("manager"), "blog.publish")).toThrow();
    expect(() => authorize(ctx("manager"), "blog.write")).not.toThrow();
  });
});

describe("blog drafts", () => {
  it("template draft uses only the merchant's words and invents nothing", () => {
    const d = buildTemplateBlogDraft({ title: "Care for <b>wool</b>", points: ["wash cold", "dry flat"], storeName: "Aurora" });
    expect(d.title).toBe("Care for b wool /b");
    expect(d.body).toBe("Wash cold.\n\nDry flat.\n");
    expect(d.excerpt).toBe("Wash cold.");
    expect(containsHtml(d.body)).toBe(false);
  });

  it("an AI answer is parsed, tags are stripped, unusable answers return null", () => {
    const ok = parseAiBlogDraft('Here: {"title":"Wool care","excerpt":"Short","body":"# Care\\n\\nWash <script>alert(1)</script> cold and dry flat always.","seoTitle":"t","seoDescription":"d"}');
    expect(ok).not.toBeNull();
    expect(ok!.body).not.toMatch(/<|>/);
    expect(parseAiBlogDraft("no json")).toBeNull();
    expect(parseAiBlogDraft('{"title":"x","body":"short"}')).toBeNull();
  });
});
