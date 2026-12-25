/**
 * Blog (native stores). Posts live per store; the body is plain text with a small markdown subset that is never
 * stored or rendered as HTML (src/lib/blog-body.ts).
 *
 * Rules: merchant functions authorize first (`blog.write` for drafts, `blog.publish` for what shoppers read),
 * resolve the store through the tenant-scoped getStore and scope every query by tenant AND store. Another
 * tenant's store or post id behaves exactly like a missing one. Public reads take a store resolved from the
 * public slug/host and return PUBLISHED posts of an ACTIVE store only; drafts and archived posts never leave
 * the merchant functions (the authenticated preview uses the separate `preview*` readers).
 *
 * State machine: draft -> published -> draft (unpublish); draft|published -> archived -> draft (restore).
 * Every change is audited with ids and the status, never with the post text.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { BLOG_SLUG_RE, blogPlainText, blogSlugify, containsHtml } from "@/lib/blog-body";
import { BLOG_BODY_MAX, BLOG_EXCERPT_MAX, BLOG_TITLE_MAX } from "@/lib/blog-limits";
import { META_DESCRIPTION_MAX, META_TITLE_MAX } from "@/lib/seo-preview";
import type { Db } from "@/server/db/factory";
import { blogPosts, mediaAssets, type BlogPost, type BlogStatus, type Store } from "@/server/db/schema";
import { authorize, type TenantContext } from "@/server/tenancy/permissions";
import { recordAudit } from "./audit";
import { DomainError } from "./errors";
import { publicImageForAsset, type PublicImage } from "./media";
import { getStore } from "./stores";
import { zodFieldErrors } from "./validation";

export { BLOG_BODY_MAX, BLOG_EXCERPT_MAX, BLOG_TITLE_MAX };
export const BLOG_PAGE_SIZE = 12;
export const MAX_POSTS_PER_STORE = 500;
export const MAX_BLOG_SITEMAP = 1000;

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const INVISIBLE = /[\u00AD\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF]/;
/** One-line text: no markup characters at all (titles and search text are shown inside HTML attributes and cards). */
const line = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .refine((v) => v.isWellFormed(), "Remove invalid or broken characters.")
    .refine((v) => !CONTROL.test(v) && !INVISIBLE.test(v), "Remove control or hidden characters.")
    .refine((v) => !/[<>]/.test(v), "Remove the angle brackets < and >. HTML is not supported.");

export const blogInput = z.object({
  title: line(BLOG_TITLE_MAX, `Use at most ${BLOG_TITLE_MAX} characters.`).refine((v) => v.length > 0, "Enter a title."),
  slug: z.string().trim().toLowerCase().max(80, "Use at most 80 characters.").optional(),
  excerpt: line(BLOG_EXCERPT_MAX, `Use at most ${BLOG_EXCERPT_MAX} characters.`).default(""),
  body: z
    .string()
    .max(BLOG_BODY_MAX, `The post is too long. Use at most ${BLOG_BODY_MAX} characters.`)
    .refine((v) => v.isWellFormed(), "Remove invalid or broken characters.")
    .refine((v) => !CONTROL.test(v.replace(/[\t\r\n]/g, "")) && !INVISIBLE.test(v), "Remove control or hidden characters.")
    .refine((v) => !containsHtml(v), "HTML is not supported. Remove tags such as <b> or <script>; use the simple formatting shown under the text box.")
    .default(""),
  seoTitle: line(META_TITLE_MAX, `Use at most ${META_TITLE_MAX} characters.`).default(""),
  seoDescription: line(META_DESCRIPTION_MAX, `Use at most ${META_DESCRIPTION_MAX} characters.`).default(""),
  coverMediaId: z.union([z.uuid(), z.literal(""), z.null()]).optional(),
});
export type BlogInput = z.input<typeof blogInput>;

function parse(input: unknown): z.output<typeof blogInput> {
  const r = blogInput.safeParse(input);
  if (!r.success) throw new DomainError("validation", "Please correct the highlighted fields.", zodFieldErrors(r.error));
  return r.data;
}

const uuid = z.uuid();
function assertUuid(id: string): void {
  if (!uuid.safeParse(id).success) throw new DomainError("not_found", "Post not found.");
}

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, i = 0; cur && typeof cur === "object" && i < 4; i++) {
    const err = cur as { code?: string; cause?: unknown };
    if (err.code === "23505") return true;
    cur = err.cause;
  }
  return false;
}

async function nativeStore(db: Db, ctx: TenantContext, storeId: string, action: "blog.write" | "blog.publish"): Promise<Store> {
  authorize(ctx, action);
  const store = await getStore(db, ctx, storeId);
  if (store.mode !== "native") throw new DomainError("validation", "The blog is available for stores created here. A connected store keeps its blog on its own platform.");
  return store;
}

async function loadPost(db: Db, ctx: TenantContext, store: Store, postId: string): Promise<BlogPost> {
  assertUuid(postId);
  const [p] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.id, postId)))
    .limit(1);
  if (!p) throw new DomainError("not_found", "Post not found.");
  return p;
}

async function checkCover(db: Db, store: Store, coverMediaId: string | null | undefined): Promise<string | null> {
  if (!coverMediaId) return null;
  const [a] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.tenantId, store.tenantId), eq(mediaAssets.storeId, store.id), eq(mediaAssets.id, coverMediaId)))
    .limit(1);
  if (!a) throw new DomainError("validation", "That photo was not found in this store's media library.", { coverMediaId: "Choose a photo from your library." });
  return a.id;
}

/** First free slug: base, base-2, base-3 ... (bounded). */
async function freeSlug(db: Db, store: Store, base: string, ignoreId?: string): Promise<string> {
  const root = (base || "post").slice(0, 76).replace(/-+$/g, "") || "post";
  for (let n = 1; n <= 60; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const [hit] = await db.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.storeId, store.id), eq(blogPosts.slug, candidate))).limit(1);
    if (!hit || hit.id === ignoreId) return candidate;
  }
  return `${root}-${crypto.randomUUID().slice(0, 6)}`;
}

/* --------------------------------------------------------------- merchant */

export interface CreatePostOptions {
  origin?: "manual" | "template" | "ai";
}

export async function createPost(db: Db, ctx: TenantContext, storeId: string, input: BlogInput, opts: CreatePostOptions = {}): Promise<BlogPost> {
  const store = await nativeStore(db, ctx, storeId, "blog.write");
  const data = parse(input);
  const explicit = data.slug ? data.slug : "";
  if (explicit && !BLOG_SLUG_RE.test(explicit)) throw new DomainError("validation", "Please correct the highlighted fields.", { slug: "Use lowercase letters, numbers and single hyphens." });
  const cover = await checkCover(db, store, data.coverMediaId);
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(blogPosts).where(and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id)))) as [{ n: number }];
  if (n >= MAX_POSTS_PER_STORE) throw new DomainError("limit_reached", `A store can hold ${MAX_POSTS_PER_STORE} posts. Archive or reuse an old one.`);
  for (let attempt = 0; attempt < 10; attempt++) {
    // An explicit address that is taken is refused; an address derived from the title gets a -2, -3 suffix.
    const slug = explicit ? explicit : await freeSlug(db, store, blogSlugify(data.title));
    if (explicit) {
      const [hit] = await db.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.storeId, store.id), eq(blogPosts.slug, slug))).limit(1);
      if (hit) throw new DomainError("conflict", "Another post already uses this address.", { slug: "This address is already used. Choose another." });
    }
    try {
      const [row] = await db
        .insert(blogPosts)
        .values({ tenantId: ctx.tenantId, storeId: store.id, slug, title: data.title, excerpt: data.excerpt, body: data.body, coverMediaId: cover, seoTitle: data.seoTitle, seoDescription: data.seoDescription, status: "draft", authorUserId: ctx.userId, origin: opts.origin ?? "manual" })
        .returning();
      await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: "blog.post.created", targetType: "blog_post", targetId: row!.id, summary: { origin: row!.origin } });
      return row!;
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      if (explicit) throw new DomainError("conflict", "Another post already uses this address.", { slug: "This address is already used. Choose another." });
    }
  }
  throw new DomainError("conflict", "Could not find a free address for this post. Try again.");
}

export async function updatePost(db: Db, ctx: TenantContext, storeId: string, postId: string, input: BlogInput): Promise<BlogPost> {
  const store = await nativeStore(db, ctx, storeId, "blog.write");
  const current = await loadPost(db, ctx, store, postId);
  if (current.status === "archived") throw new DomainError("conflict", "Restore this post before editing it.");
  // Edits to a live post change what shoppers read at once, so they need the same permission as publishing.
  if (current.status === "published") authorize(ctx, "blog.publish");
  const data = parse(input);
  if (current.status === "published" && (!data.title.trim() || !blogPlainText(data.body).trim())) throw new DomainError("validation", "A published post needs some text. Unpublish it first if you want to empty it.", { body: "Add the post text." });
  const cover = await checkCover(db, store, data.coverMediaId);
  // The address is locked once the post has been published, so a link that was shared never breaks.
  let slug = current.slug;
  if (data.slug && data.slug !== current.slug) {
    if (current.publishedAt) throw new DomainError("validation", "Please correct the highlighted fields.", { slug: "The address cannot change after a post was published." });
    if (!BLOG_SLUG_RE.test(data.slug)) throw new DomainError("validation", "Please correct the highlighted fields.", { slug: "Use lowercase letters, numbers and single hyphens." });
    slug = data.slug;
  }
  try {
    const [row] = await db
      .update(blogPosts)
      .set({ slug, title: data.title, excerpt: data.excerpt, body: data.body, coverMediaId: cover, seoTitle: data.seoTitle, seoDescription: data.seoDescription, authorUserId: ctx.userId, updatedAt: new Date() })
      .where(and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.id, postId)))
      .returning();
    if (!row) throw new DomainError("not_found", "Post not found.");
    await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: "blog.post.updated", targetType: "blog_post", targetId: row.id, summary: { status: row.status, slugChanged: slug !== current.slug } });
    return row;
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("conflict", "Another post already uses this address.", { slug: "This address is already used. Choose another." });
    throw e;
  }
}

/** Status changes. `from` is checked IN the update, so two clicks can never double-apply. */
async function transition(db: Db, ctx: TenantContext, storeId: string, postId: string, to: BlogStatus, from: BlogStatus[], action: "blog.write" | "blog.publish", audit: string): Promise<BlogPost> {
  const store = await nativeStore(db, ctx, storeId, action);
  const current = await loadPost(db, ctx, store, postId);
  if (!from.includes(current.status)) throw new DomainError("conflict", `This post is ${current.status}, so it cannot be moved to ${to}. Refresh to see its current state.`);
  if (to === "published") {
    if (!current.title.trim() || !blogPlainText(current.body).trim()) throw new DomainError("validation", "Write some text before publishing.", { body: "Add the post text first." });
  }
  const now = new Date();
  const [row] = await db
    .update(blogPosts)
    .set({ status: to, publishedAt: to === "published" ? (current.publishedAt ?? now) : current.publishedAt, updatedAt: now })
    .where(and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.id, postId), eq(blogPosts.status, current.status)))
    .returning();
  if (!row) throw new DomainError("conflict", "This post just changed. Refresh to see its current state.");
  await recordAudit(db, { tenantId: ctx.tenantId, storeId: store.id, actorType: "user", actorId: ctx.userId, action: audit, targetType: "blog_post", targetId: row.id, summary: { from: current.status, to } });
  return row;
}

export const publishPost = (db: Db, ctx: TenantContext, storeId: string, postId: string) => transition(db, ctx, storeId, postId, "published", ["draft"], "blog.publish", "blog.post.published");
export const unpublishPost = (db: Db, ctx: TenantContext, storeId: string, postId: string) => transition(db, ctx, storeId, postId, "draft", ["published"], "blog.publish", "blog.post.unpublished");
export const archivePost = (db: Db, ctx: TenantContext, storeId: string, postId: string) => transition(db, ctx, storeId, postId, "archived", ["draft", "published"], "blog.publish", "blog.post.archived");
/** Restoring an archived post makes it a draft (never straight to public). */
export const restorePost = (db: Db, ctx: TenantContext, storeId: string, postId: string) => transition(db, ctx, storeId, postId, "draft", ["archived"], "blog.write", "blog.post.restored");

export interface PostListRow {
  id: string;
  slug: string;
  title: string;
  status: BlogStatus;
  origin: string;
  publishedAt: Date | null;
  updatedAt: Date;
}

export async function listPosts(db: Db, ctx: TenantContext, storeId: string, opts: { status?: BlogStatus; page?: number } = {}) {
  const store = await nativeStore(db, ctx, storeId, "blog.write");
  const where = and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id), opts.status ? eq(blogPosts.status, opts.status) : undefined);
  const [{ total }] = (await db.select({ total: sql<number>`count(*)::int` }).from(blogPosts).where(where)) as [{ total: number }];
  const page = Math.min(Math.max(Math.trunc(opts.page ?? 1) || 1, 1), 200);
  const rows: PostListRow[] = await db
    .select({ id: blogPosts.id, slug: blogPosts.slug, title: blogPosts.title, status: blogPosts.status, origin: blogPosts.origin, publishedAt: blogPosts.publishedAt, updatedAt: blogPosts.updatedAt })
    .from(blogPosts)
    .where(where)
    .orderBy(desc(blogPosts.updatedAt), asc(blogPosts.id))
    .limit(BLOG_PAGE_SIZE)
    .offset((page - 1) * BLOG_PAGE_SIZE);
  return { rows, total, page, totalPages: Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE)) };
}

export async function getPost(db: Db, ctx: TenantContext, storeId: string, postId: string): Promise<BlogPost> {
  const store = await nativeStore(db, ctx, storeId, "blog.write");
  return loadPost(db, ctx, store, postId);
}

/** Finds a post by title words or address (assistant). Bounded; never leaves the store. */
export async function findPostByRef(db: Db, ctx: TenantContext, storeId: string, ref: string): Promise<{ id: string; title: string; status: BlogStatus } | null> {
  const store = await nativeStore(db, ctx, storeId, "blog.write");
  const q = ref.trim().toLowerCase().slice(0, 140);
  if (!q) return null;
  const rows = await db
    .select({ id: blogPosts.id, title: blogPosts.title, slug: blogPosts.slug, status: blogPosts.status })
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, ctx.tenantId), eq(blogPosts.storeId, store.id)))
    .orderBy(desc(blogPosts.updatedAt))
    .limit(MAX_POSTS_PER_STORE);
  return rows.find((r) => r.slug === q || r.title.toLowerCase() === q) ?? rows.find((r) => r.title.toLowerCase().includes(q) || q.includes(r.slug)) ?? null;
}

/* ----------------------------------------------------------------- public */

export interface PublicPostCard {
  slug: string;
  title: string;
  excerpt: string;
  publishedAt: Date;
  cover: PublicImage | null;
}
export interface PublicPostFull extends PublicPostCard {
  body: string;
  /** True for an unpublished post shown in the authenticated preview. */
  isDraft: boolean;
  seoTitle: string;
  seoDescription: string;
  updatedAt: Date;
}

type StoreRef = Pick<Store, "id" | "tenantId" | "status">;

async function cardOf(db: Db, store: StoreRef, p: BlogPost): Promise<PublicPostFull> {
  const cover = p.coverMediaId ? await publicImageForAsset(db, store, p.coverMediaId, p.title) : null;
  return { slug: p.slug, title: p.title, excerpt: p.excerpt, body: p.body, isDraft: p.status !== "published", seoTitle: p.seoTitle, seoDescription: p.seoDescription, publishedAt: p.publishedAt ?? p.createdAt, updatedAt: p.updatedAt, cover };
}

/** Published posts of an active store, newest first. */
export async function listPublicPosts(db: Db, store: StoreRef, opts: { page?: number } = {}) {
  if (store.status !== "active") return { items: [] as PublicPostCard[], total: 0, page: 1, totalPages: 1 };
  const where = and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.status, "published"));
  const [{ total }] = (await db.select({ total: sql<number>`count(*)::int` }).from(blogPosts).where(where)) as [{ total: number }];
  const page = Math.min(Math.max(Math.trunc(opts.page ?? 1) || 1, 1), Math.min(200, Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE))));
  const rows = await db.select().from(blogPosts).where(where).orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id)).limit(BLOG_PAGE_SIZE).offset((page - 1) * BLOG_PAGE_SIZE);
  const items = await Promise.all(rows.map(async (r) => {
    const { body: _b, seoTitle: _t, seoDescription: _d, updatedAt: _u, isDraft: _i, ...card } = await cardOf(db, store, r);
    void _b; void _t; void _d; void _u; void _i;
    return card;
  }));
  return { items, total, page, totalPages: Math.max(1, Math.ceil(total / BLOG_PAGE_SIZE)) };
}

export async function getPublicPost(db: Db, store: StoreRef, slug: string): Promise<PublicPostFull | null> {
  if (store.status !== "active") return null;
  const s = slug.trim().toLowerCase().slice(0, 80);
  if (!BLOG_SLUG_RE.test(s)) return null;
  const [p] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.status, "published"), eq(blogPosts.slug, s)))
    .limit(1);
  return p ? cardOf(db, store, p) : null;
}

/** True when the store has at least one published post (used to show a Blog link only when there is something to read). */
export async function hasPublicPosts(db: Db, store: StoreRef): Promise<boolean> {
  if (store.status !== "active") return false;
  const [r] = await db.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.status, "published"))).limit(1);
  return Boolean(r);
}

/** Sitemap rows: slug + last change of published posts. Bounded. */
export async function listBlogSitemapRows(db: Db, store: StoreRef): Promise<{ slug: string; updatedAt: Date }[]> {
  if (store.status !== "active") return [];
  return db
    .select({ slug: blogPosts.slug, updatedAt: blogPosts.updatedAt })
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), eq(blogPosts.status, "published")))
    .orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id))
    .limit(MAX_BLOG_SITEMAP);
}

/* ---------------------------------------------------------------- preview */
/* Used ONLY by the authenticated preview route, after it resolved the store with the tenant-scoped getStore and
   authorized the viewer. Shows drafts (never archived posts) and is never indexed. */

export async function previewListPosts(db: Db, store: StoreRef) {
  const rows = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), sql`${blogPosts.status} in ('draft', 'published')`))
    .orderBy(desc(blogPosts.updatedAt), asc(blogPosts.id))
    .limit(BLOG_PAGE_SIZE);
  const items = await Promise.all(rows.map(async (r) => {
    const { body: _b, seoTitle: _t, seoDescription: _d, updatedAt: _u, isDraft: _i, ...card } = await cardOf(db, store, r);
    void _b; void _t; void _d; void _u; void _i;
    return card;
  }));
  return { items, total: items.length, page: 1, totalPages: 1 };
}

export async function previewGetPost(db: Db, store: StoreRef, slug: string): Promise<PublicPostFull | null> {
  const s = slug.trim().toLowerCase().slice(0, 80);
  if (!BLOG_SLUG_RE.test(s)) return null;
  const [p] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.tenantId, store.tenantId), eq(blogPosts.storeId, store.id), sql`${blogPosts.status} in ('draft', 'published')`, eq(blogPosts.slug, s)))
    .limit(1);
  return p ? cardOf(db, store, p) : null;
}
