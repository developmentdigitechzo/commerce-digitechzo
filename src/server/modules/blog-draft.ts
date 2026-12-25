/**
 * Blog drafts for the assistant. Two drafters, always labelled and always saved as a DRAFT (never published):
 * - "template": built only from the title and points the merchant typed. Needs no AI and claims none.
 * - "ai": a text model through the AI gateway with the organization's OWN key (redaction, usage ledger), used only
 *   when a key is configured. Any failure or unusable answer falls back to the template with an honest note.
 */
import { z } from "zod";
import { containsHtml } from "@/lib/blog-body";
import { BLOG_BODY_MAX, BLOG_EXCERPT_MAX, BLOG_TITLE_MAX } from "@/lib/blog-limits";
import { checkTextAgainstClaims } from "@/lib/brand-profile";
import { META_DESCRIPTION_MAX, META_TITLE_MAX } from "@/lib/seo-preview";
import { tenantTextAdapter } from "@/server/ai/providers/http-text";
import { AiService } from "@/server/ai/service";
import { resolveTenantAiProvider } from "@/server/ai/tenant-provider";
import type { Db } from "@/server/db/factory";
import { authorize, can, type TenantContext } from "@/server/tenancy/permissions";
import { createPost } from "./blog";
import { getBrandProfile } from "./brand-profile";
import { DomainError, isDomainError } from "./errors";
import { getStore } from "./stores";

export const BLOG_DRAFT_FEATURE_KEY = "blog.draft";
export const MAX_POINTS = 8;

export interface BlogDraftContent {
  title: string;
  excerpt: string;
  body: string;
  seoTitle: string;
  seoDescription: string;
}

const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
const oneLine = (s: string) => s.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim();
const sentence = (s: string) => {
  const t = oneLine(s);
  if (!t) return "";
  const cap = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?…]$/.test(cap) ? cap : `${cap}.`;
};

/** Deterministic template: the merchant's own words, nothing added. */
export function buildTemplateBlogDraft(input: { title: string; points: string[]; storeName: string }): BlogDraftContent {
  const title = cut(oneLine(input.title), BLOG_TITLE_MAX);
  const points = input.points.map(oneLine).filter(Boolean).slice(0, MAX_POINTS);
  const paragraphs = points.map(sentence);
  const body = paragraphs.length ? `${paragraphs.join("\n\n")}\n` : "";
  const excerpt = cut(paragraphs[0] ?? "", BLOG_EXCERPT_MAX);
  return { title, excerpt, body, seoTitle: cut(`${title} | ${input.storeName}`, META_TITLE_MAX), seoDescription: cut(excerpt, META_DESCRIPTION_MAX) };
}

const aiSchema = z.object({
  title: z.string().trim().min(2).max(300),
  excerpt: z.string().trim().max(600).default(""),
  body: z.string().trim().min(20).max(BLOG_BODY_MAX),
  seoTitle: z.string().trim().max(300).default(""),
  seoDescription: z.string().trim().max(600).default(""),
});

/** Parses a model answer into a draft, or null when it is not usable. Tags are stripped; markup never reaches storage. */
export function parseAiBlogDraft(text: string): BlogDraftContent | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const r = aiSchema.safeParse(raw);
  if (!r.success) return null;
  const strip = (s: string) => s.replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  const line = (s: string, max: number) => cut(oneLine(strip(s)), max);
  const body = strip(r.data.body);
  if (containsHtml(body) || body.length < 20) return null;
  return {
    title: line(r.data.title, BLOG_TITLE_MAX),
    excerpt: line(r.data.excerpt, BLOG_EXCERPT_MAX),
    body: cut(body, BLOG_BODY_MAX),
    seoTitle: line(r.data.seoTitle, META_TITLE_MAX),
    seoDescription: line(r.data.seoDescription, META_DESCRIPTION_MAX),
  };
}

export interface BlogDraftResult {
  postId: string;
  title: string;
  source: "template" | "ai";
  note: string | null;
  warnings: string[];
}

/**
 * Creates a DRAFT post from a merchant title and points. `mode: "ai"` uses the organization's own text key when
 * one is configured; otherwise, or on any failure, a plain template is saved with a note saying why.
 */
export async function draftBlogPost(db: Db, ctx: TenantContext, storeId: string, input: { title: string; points?: string[]; mode?: "template" | "ai"; requestId?: string }): Promise<BlogDraftResult> {
  authorize(ctx, "blog.write");
  const store = await getStore(db, ctx, storeId);
  const title = oneLine(input.title);
  if (!title) throw new DomainError("validation", "Give the post a title first.", { title: "Enter a title." });
  const points = (input.points ?? []).map(oneLine).filter(Boolean).slice(0, MAX_POINTS);
  const template = buildTemplateBlogDraft({ title, points, storeName: store.name });
  let content = template;
  let source: "template" | "ai" = "template";
  let note: string | null = null;
  let warnings: string[] = [];

  if (input.mode === "ai") {
    const res = await resolveTenantAiProvider(db, ctx, "text");
    if (!res.configured) {
      note = "No AI key is set up, so this is a plain template built only from what you typed.";
    } else {
      try {
        const brand = can(ctx.role, "brand.read") ? (await getBrandProfile(db, ctx, store.id)).content : null;
        const adapter = tenantTextAdapter(res);
        const ai = new AiService(db, { providers: [adapter], routing: { version: "tenant-key-1", preferences: { default: [adapter.id] }, maxFallbacks: 0 }, maxRetries: 1, timeoutMs: 60_000, capExempt: res.source === "tenant" });
        const system = [
          "You write a blog post draft for an online store. Output ONE JSON object and nothing else.",
          'Keys: "title", "excerpt" (max 250 characters), "body", "seoTitle" (max 60 characters), "seoDescription" (max 155 characters).',
          'The body is plain text with this light markup only: "# Heading", "## Sub heading", "- list item", blank lines between paragraphs. No HTML.',
          "Use ONLY the title and points given. Never invent facts, statistics, quotes, prices, offers, deadlines, certifications, awards, health or performance claims.",
          "If something is unknown, write around it; do not guess. No superlatives such as best or number one. No emojis.",
          `Write in the language with code "${brand?.contentLanguage || "en"}".`,
          brand?.prohibitedClaims.length ? `Never use these phrases: ${brand.prohibitedClaims.map((c) => `"${c}"`).join(", ")}.` : "",
        ].filter(Boolean).join("\n");
        const user = JSON.stringify({ store: store.name, brand: brand ? { name: brand.brandName, voice: brand.voice, tone: brand.toneNote, audience: brand.targetAudience } : undefined, post: { title, points } });
        const out = await ai.invoke(ctx, {
          requestId: `blog:${input.requestId ?? crypto.randomUUID()}`,
          featureKey: BLOG_DRAFT_FEATURE_KEY,
          taskType: "text_generation",
          storeId,
          dataSensitivity: "internal",
          requiredCapabilities: ["structured_output"],
          maxOutputTokens: 2500,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        });
        const parsed = parseAiBlogDraft(out.text);
        if (!parsed) {
          note = "The AI answer could not be used, so this is a plain template built from what you typed. The request still counted in your AI usage.";
        } else {
          content = { ...parsed, title: parsed.title || title };
          source = "ai";
          if (brand) warnings = checkTextAgainstClaims(`${content.title}\n${content.excerpt}\n${content.body}`, { prohibitedClaims: brand.prohibitedClaims, regulatedCategory: brand.regulatedCategory }).reasons;
        }
      } catch (e) {
        note = `${isDomainError(e) ? e.message : "The AI provider could not be reached."} This is a plain template built from what you typed.`;
      }
    }
  }

  const post = await createPost(db, ctx, storeId, { title: content.title, excerpt: content.excerpt, body: content.body, seoTitle: content.seoTitle, seoDescription: content.seoDescription }, { origin: source });
  return { postId: post.id, title: post.title, source, note, warnings };
}
