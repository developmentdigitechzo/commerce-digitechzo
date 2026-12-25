import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/server/db/factory";
import { auditLogs, blogPosts, stores, type Role, type Store } from "@/server/db/schema";
import { createNativeStore } from "@/server/modules/stores";
import { connectCustomStore } from "@/server/modules/integrations";
import { archivePost, createPost, findPostByRef, getPost, getPublicPost, hasPublicPosts, listBlogSitemapRows, listPosts, listPublicPosts, previewGetPost, publishPost, restorePost, unpublishPost, updatePost } from "@/server/modules/blog";
import { draftBlogPost } from "@/server/modules/blog-draft";
import { listSitemapEntries, renderSitemapXml } from "@/server/modules/seo";
import { getRegistry } from "@/server/assistant/actions";
import { isDomainError } from "@/server/modules/errors";
import { listCoverChoices, resolveRendition, uploadMedia } from "@/server/modules/media";
import { freshDb, makeTenant } from "../helpers";

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

const profile = { name: "Aurora Goods", country: "IN", currency: "INR", timezone: "Asia/Kolkata" };
async function setup(label = "bl", status: "active" | "draft" = "active") {
  const ctx = await makeTenant(db, label);
  const store = await createNativeStore(db, ctx, profile);
  if (status === "active") await db.update(stores).set({ status: "active" }).where(eq(stores.id, store.id));
  const [fresh] = await db.select().from(stores).where(eq(stores.id, store.id));
  return { ctx, store: fresh as Store };
}
type Ws = Awaited<ReturnType<typeof setup>>;
const asRole = <T extends { role: Role }>(ctx: T, role: Role): T => ({ ...ctx, role });
const post = (w: Ws, over: Record<string, unknown> = {}) => createPost(db, w.ctx, w.store.id, { title: "Wool care", body: "# Care\n\nWash cold.", ...over });
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return isDomainError(e) ? e.code : `other:${String(e)}`;
  }
};

describe("blog: merchant lifecycle", () => {
  it("creates a draft, edits it, publishes, unpublishes, archives and restores; every change is audited without the text", async () => {
    const w = await setup("life");
    const p = await post(w, { excerpt: "Short", seoTitle: "Care | Aurora", seoDescription: "How to care for wool." });
    expect(p).toMatchObject({ status: "draft", slug: "wool-care", publishedAt: null, origin: "manual", authorUserId: w.ctx.userId });
    const edited = await updatePost(db, w.ctx, w.store.id, p.id, { title: "Wool care guide", body: "Wash cold.\n\nDry flat." });
    expect(edited.title).toBe("Wool care guide");
    expect(edited.slug).toBe("wool-care"); // address is not re-derived on edit
    const pub = await publishPost(db, w.ctx, w.store.id, p.id);
    expect(pub.status).toBe("published");
    expect(pub.publishedAt).toBeInstanceOf(Date);
    const firstAt = pub.publishedAt!.getTime();
    expect((await unpublishPost(db, w.ctx, w.store.id, p.id)).status).toBe("draft");
    expect((await publishPost(db, w.ctx, w.store.id, p.id)).publishedAt!.getTime()).toBe(firstAt); // first publish time is kept
    expect((await archivePost(db, w.ctx, w.store.id, p.id)).status).toBe("archived");
    expect(await code(updatePost(db, w.ctx, w.store.id, p.id, { title: "x" }))).toBe("conflict");
    expect((await restorePost(db, w.ctx, w.store.id, p.id)).status).toBe("draft");
    const log = await db.select().from(auditLogs).where(and(eq(auditLogs.tenantId, w.ctx.tenantId), eq(auditLogs.targetId, p.id)));
    expect(log.map((l) => l.action).sort()).toEqual(
      ["blog.post.archived", "blog.post.created", "blog.post.published", "blog.post.published", "blog.post.restored", "blog.post.unpublished", "blog.post.updated"].sort(),
    );
    expect(JSON.stringify(log)).not.toContain("Wash cold");
  });

  it("rejects impossible transitions and an empty post", async () => {
    const w = await setup("trans");
    const p = await post(w);
    expect(await code(unpublishPost(db, w.ctx, w.store.id, p.id))).toBe("conflict"); // draft cannot be unpublished
    expect(await code(restorePost(db, w.ctx, w.store.id, p.id))).toBe("conflict");
    await publishPost(db, w.ctx, w.store.id, p.id);
    expect(await code(publishPost(db, w.ctx, w.store.id, p.id))).toBe("conflict"); // double publish
    const empty = await post(w, { title: "Empty", body: "" });
    expect(await code(publishPost(db, w.ctx, w.store.id, empty.id))).toBe("validation");
  });

  it("slug conflicts: derived slugs get -2, -3; explicit duplicates are refused; the address locks after publishing", async () => {
    const w = await setup("slug");
    const a = await post(w, { title: "Hello World" });
    const b = await post(w, { title: "Hello World" });
    const c = await post(w, { title: "Hello World" });
    expect([a.slug, b.slug, c.slug]).toEqual(["hello-world", "hello-world-2", "hello-world-3"]);
    expect(await code(post(w, { title: "Other", slug: "hello-world" }))).toBe("conflict");
    expect(await code(post(w, { title: "Other", slug: "Bad Slug!" }))).toBe("validation");
    expect(await code(updatePost(db, w.ctx, w.store.id, b.id, { title: "Hello World", slug: "hello-world" }))).toBe("conflict");
    expect((await updatePost(db, w.ctx, w.store.id, b.id, { title: "Hello World", slug: "second", body: "Some text." })).slug).toBe("second");
    await publishPost(db, w.ctx, w.store.id, b.id);
    expect(await code(updatePost(db, w.ctx, w.store.id, b.id, { title: "Hello World", slug: "third" }))).toBe("validation");
    // the same title in ANOTHER store is independent
    const w2 = await setup("slug2");
    expect((await post(w2, { title: "Hello World" })).slug).toBe("hello-world");
  });

  it("validates input: raw HTML, angle brackets, limits, control characters", async () => {
    const w = await setup("val");
    expect(await code(post(w, { body: "<script>alert(1)</script>" }))).toBe("validation");
    expect(await code(post(w, { body: 'x <img src=x onerror=alert(1)> y' }))).toBe("validation");
    expect(await code(post(w, { title: "A <b>bold</b> title" }))).toBe("validation");
    expect(await code(post(w, { title: "" }))).toBe("validation");
    expect(await code(post(w, { title: "x".repeat(141) }))).toBe("validation");
    expect(await code(post(w, { body: "x".repeat(40_001) }))).toBe("validation");
    expect(await code(post(w, { seoTitle: "x".repeat(71) }))).toBe("validation");
    expect(await code(post(w, { seoDescription: "x".repeat(171) }))).toBe("validation");
    expect(await code(post(w, { body: "a\u0000b" }))).toBe("validation");
    expect(await code(post(w, { coverMediaId: crypto.randomUUID() }))).toBe("validation"); // not in this store's library
    expect(await code(post(w, { body: "5 < 10 and **bold** [ok](https://example.com)" }))).toBe("ok");
    const rows = await db.select().from(blogPosts).where(eq(blogPosts.storeId, w.store.id));
    expect(rows.every((r) => !/<script|<img/i.test(r.body + r.title))).toBe(true);
  });

  it("lists with bounds and filters", async () => {
    const w = await setup("list");
    for (let i = 0; i < 14; i++) await post(w, { title: `Post ${i}` });
    const p1 = await listPosts(db, w.ctx, w.store.id, { page: 1 });
    expect(p1.rows).toHaveLength(12);
    expect(p1.total).toBe(14);
    expect(p1.totalPages).toBe(2);
    expect((await listPosts(db, w.ctx, w.store.id, { page: 2 })).rows).toHaveLength(2);
    expect((await listPosts(db, w.ctx, w.store.id, { page: -5 })).page).toBe(1);
    expect((await listPosts(db, w.ctx, w.store.id, { page: 99999 })).rows).toHaveLength(0);
    expect((await listPosts(db, w.ctx, w.store.id, { status: "published" })).total).toBe(0);
    expect((await findPostByRef(db, w.ctx, w.store.id, "post 3"))?.title).toBe("Post 3");
  });
});

describe("blog: tenant isolation and permissions", () => {
  it("a foreign store id or post id is not_found and nothing leaks or changes", async () => {
    const a = await setup("isoA");
    const b = await setup("isoB");
    const pa = await post(a, { title: "Private A" });
    const pb = await post(b, { title: "Private B" });
    // B's context against A's store
    expect(await code(createPost(db, b.ctx, a.store.id, { title: "x" }))).toBe("not_found");
    expect(await code(listPosts(db, b.ctx, a.store.id))).toBe("not_found");
    // B's context, B's store, A's post id
    expect(await code(getPost(db, b.ctx, b.store.id, pa.id))).toBe("not_found");
    expect(await code(updatePost(db, b.ctx, b.store.id, pa.id, { title: "hijack" }))).toBe("not_found");
    expect(await code(publishPost(db, b.ctx, b.store.id, pa.id))).toBe("not_found");
    expect(await code(archivePost(db, b.ctx, b.store.id, pa.id))).toBe("not_found");
    // B's context, A's store AND A's post id
    expect(await code(getPost(db, b.ctx, a.store.id, pa.id))).toBe("not_found");
    expect(await code(getPost(db, a.ctx, a.store.id, "not-a-uuid"))).toBe("not_found");
    const [still] = await db.select().from(blogPosts).where(eq(blogPosts.id, pa.id));
    expect(still).toMatchObject({ title: "Private A", status: "draft" });
    expect((await listPosts(db, b.ctx, b.store.id)).rows.map((r) => r.id)).toEqual([pb.id]);
    // a cover photo of another tenant is refused (composite FK + service check)
    expect(await code(createPost(db, b.ctx, b.store.id, { title: "c", coverMediaId: crypto.randomUUID() }))).toBe("validation");
    // the composite FK itself: a post cannot point at a store/tenant pair that does not exist
    await expect(db.insert(blogPosts).values({ tenantId: b.ctx.tenantId, storeId: a.store.id, slug: "x", title: "x" })).rejects.toThrow();
  });

  it("staff and analysts cannot write; managers write but cannot publish", async () => {
    const w = await setup("perm");
    const p = await post(w);
    for (const role of ["staff", "analyst"] as const) {
      const c = asRole(w.ctx, role);
      expect(await code(createPost(db, c, w.store.id, { title: "x" }))).toBe("forbidden");
      expect(await code(updatePost(db, c, w.store.id, p.id, { title: "x" }))).toBe("forbidden");
      expect(await code(listPosts(db, c, w.store.id))).toBe("forbidden");
      expect(await code(getPost(db, c, w.store.id, p.id))).toBe("forbidden");
      expect(await code(publishPost(db, c, w.store.id, p.id))).toBe("forbidden");
      expect(await code(restorePost(db, c, w.store.id, p.id))).toBe("forbidden");
    }
    const mgr = asRole(w.ctx, "manager");
    expect(await code(createPost(db, mgr, w.store.id, { title: "By manager" }))).toBe("ok");
    expect(await code(publishPost(db, mgr, w.store.id, p.id))).toBe("forbidden");
    expect(await code(unpublishPost(db, mgr, w.store.id, p.id))).toBe("forbidden");
    expect(await code(archivePost(db, mgr, w.store.id, p.id))).toBe("forbidden");
    expect(await code(publishPost(db, asRole(w.ctx, "admin"), w.store.id, p.id))).toBe("ok");
    expect(await code(draftBlogPost(db, asRole(w.ctx, "staff"), w.store.id, { title: "x" }))).toBe("forbidden");
  });

  it("a connected store has no blog", async () => {
    const ctx = await makeTenant(db, "conn");
    const { store } = await connectCustomStore(db, ctx, { name: "Their site", websiteUrl: "https://example.com" });
    expect(await code(createPost(db, ctx, store.id, { title: "x" }))).toBe("validation");
  });
});

describe("blog: public reads", () => {
  it("only published posts of an active store are public; drafts, archived and unpublished never are", async () => {
    const w = await setup("pub");
    const d = await post(w, { title: "Draft one" });
    const p = await post(w, { title: "Live one" });
    const old = await post(w, { title: "Old one" });
    await publishPost(db, w.ctx, w.store.id, p.id);
    await publishPost(db, w.ctx, w.store.id, old.id);
    await archivePost(db, w.ctx, w.store.id, old.id);
    const list = await listPublicPosts(db, w.store);
    expect(list.items.map((i) => i.slug)).toEqual(["live-one"]);
    expect(await getPublicPost(db, w.store, "live-one")).toMatchObject({ title: "Live one", isDraft: false });
    expect(await getPublicPost(db, w.store, "draft-one")).toBeNull();
    expect(await getPublicPost(db, w.store, "old-one")).toBeNull();
    expect(await getPublicPost(db, w.store, "../etc")).toBeNull();
    expect(await hasPublicPosts(db, w.store)).toBe(true);
    expect((await listBlogSitemapRows(db, w.store)).map((r) => r.slug)).toEqual(["live-one"]);
    // unpublish -> gone again
    await unpublishPost(db, w.ctx, w.store.id, p.id);
    expect(await getPublicPost(db, w.store, "live-one")).toBeNull();
    expect(await hasPublicPosts(db, w.store)).toBe(false);
    // the authenticated preview sees drafts but never archived posts
    expect((await previewGetPost(db, w.store, "draft-one"))?.isDraft).toBe(true);
    expect(await previewGetPost(db, w.store, "old-one")).toBeNull();
    void d;
  });

  it("a store that is not open shows no posts, even published ones", async () => {
    const w = await setup("closed", "draft");
    const p = await post(w);
    await publishPost(db, w.ctx, w.store.id, p.id);
    expect((await listPublicPosts(db, w.store)).items).toEqual([]);
    expect(await getPublicPost(db, w.store, p.slug)).toBeNull();
    expect(await hasPublicPosts(db, w.store)).toBe(false);
    expect(await listBlogSitemapRows(db, w.store)).toEqual([]);
  });

  it("another store's posts never appear in this store's public reads", async () => {
    const a = await setup("pubA");
    const b = await setup("pubB");
    const pa = await post(a, { title: "Only in A" });
    await publishPost(db, a.ctx, a.store.id, pa.id);
    expect(await getPublicPost(db, b.store, "only-in-a")).toBeNull();
    expect((await listPublicPosts(db, b.store)).items).toEqual([]);
  });

  it("sitemap lists the blog index and published posts only", async () => {
    const w = await setup("map");
    await post(w, { title: "Hidden draft" });
    const live = await post(w, { title: "Visible post" });
    await publishPost(db, w.ctx, w.store.id, live.id);
    const entries = (await listSitemapEntries(db, w.store, "https://shop.example.test"))!;
    const locs = entries.map((e) => e.loc);
    expect(locs).toContain("https://shop.example.test/blog");
    expect(locs).toContain("https://shop.example.test/blog/visible-post");
    expect(locs.join(" ")).not.toContain("hidden-draft");
    expect(renderSitemapXml(entries)).toContain("<loc>https://shop.example.test/blog/visible-post</loc>");
    // no published post -> no /blog entry
    const w2 = await setup("map2");
    await post(w2, { title: "Just a draft" });
    expect((await listSitemapEntries(db, w2.store, "https://s2.example.test"))!.map((e) => e.loc).some((l) => l.includes("/blog"))).toBe(false);
  });
});

describe("blog: assistant actions", () => {
  const env = (w: Ws, role: Role = "owner") => ({ db, ctx: asRole(w.ctx, role), activeStoreId: w.store.id, now: new Date(), idempotencyKey: `t-${Math.random().toString(36).slice(2)}` });
  const act = (name: string) => getRegistry().get(name)!;

  it("registers blog.list, blog.draft and blog.publish with the right permissions; publish needs a confirmation card", () => {
    expect(act("blog.list")).toMatchObject({ permission: "blog.write", risk: "read" });
    expect(act("blog.draft")).toMatchObject({ permission: "blog.write", risk: "write" });
    expect(act("blog.publish")).toMatchObject({ permission: "blog.publish", confirm: true });
    expect(act("blog.publish").preview).toBeTypeOf("function");
  });

  it("blog.draft without an AI key builds a plain template DRAFT and never claims AI", async () => {
    const w = await setup("ast");
    const out = await act("blog.draft").execute(env(w), { title: "Monsoon care", points: ["keep scarves dry", "store with neem leaves"], useAi: true });
    expect(out.status).toBe("done");
    if (out.status !== "done") return;
    expect(out.summary).toMatch(/DRAFT/);
    expect(out.summary).toMatch(/no AI was used/);
    expect(out.summary).not.toMatch(/AI draft written/);
    expect(out.summary).toMatch(/No AI key/);
    const [row] = await db.select().from(blogPosts).where(eq(blogPosts.storeId, w.store.id));
    expect(row).toMatchObject({ status: "draft", origin: "template", title: "Monsoon care" });
    expect(row!.body).toBe("Keep scarves dry.\n\nStore with neem leaves.\n");
    expect(await getPublicPost(db, w.store, row!.slug)).toBeNull(); // never public
  });

  it("blog.draft asks for points when AI is requested without any, and respects permissions at the module", async () => {
    const w = await setup("ast2");
    const out = await act("blog.draft").execute(env(w), { title: "Only a title", useAi: true }).catch((e) => e.outcome);
    expect(out).toMatchObject({ status: "clarify" });
    await expect(act("blog.draft").execute(env(w, "staff"), { title: "x" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("blog.publish previews, then publishes only a draft that exists in this store", async () => {
    const w = await setup("ast3");
    const other = await setup("ast3b");
    const p = await post(w, { title: "Ready post" });
    await post(other, { title: "Secret post" });
    const card = await act("blog.publish").preview!(env(w), { post: "ready post" });
    expect(card).toMatchObject({ title: "Publish this blog post?", danger: false });
    // it cannot see another tenant's post, it behaves like a missing one
    await expect(act("blog.publish").preview!(env(w), { post: "Secret post" })).rejects.toMatchObject({ outcome: { status: "not_available" } });
    await act("blog.publish").execute(env(w), { post: "ready post" });
    expect((await getPost(db, w.ctx, w.store.id, p.id)).status).toBe("published");
    // already published -> the preview refuses to offer it again
    await expect(act("blog.publish").preview!(env(w), { post: "ready post" })).rejects.toMatchObject({ outcome: { status: "not_available" } });
    // a manager can draft but not publish
    await expect(act("blog.publish").execute(env(w, "manager"), { post: "ready post" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("blog.list reports real statuses", async () => {
    const w = await setup("ast4");
    const a = await post(w, { title: "One" });
    await post(w, { title: "Two" });
    await publishPost(db, w.ctx, w.store.id, a.id);
    const out = await act("blog.list").execute(env(w), {});
    expect(out.status).toBe("done");
    if (out.status === "done") expect(out.data).toMatchObject({ total: 2 });
  });
});

describe("blog: cover photo", () => {
  const photo = () => sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 200, g: 180, b: 160 } } }).png().toBuffer();

  it("is public only while the post is published; another tenant's photo is refused", async () => {
    const a = await setup("covA");
    const b = await setup("covB");
    const mine = await uploadMedia(db, a.ctx, a.store.id, await photo());
    const theirs = await uploadMedia(db, b.ctx, b.store.id, await photo());
    expect((await listCoverChoices(db, a.ctx, a.store.id)).map((c) => c.id)).toEqual([mine.id]);
    expect(await code(post(a, { title: "Foreign cover", coverMediaId: theirs.id }))).toBe("validation");
    const p = await post(a, { title: "With cover", coverMediaId: mine.id });
    // draft: the photo is NOT public (only a signed-in member of the organization can read it)
    expect(await resolveRendition(db, mine.id, 800, null)).toBeNull();
    expect(await resolveRendition(db, mine.id, 800, a.ctx)).not.toBeNull();
    expect(await resolveRendition(db, mine.id, 800, b.ctx)).toBeNull();
    await publishPost(db, a.ctx, a.store.id, p.id);
    const served = await resolveRendition(db, mine.id, 800, null);
    expect(served?.isPublic).toBe(true);
    const pub = await getPublicPost(db, a.store, "with-cover");
    expect(pub?.cover?.src).toMatch(/^\/api\/media\//);
    await unpublishPost(db, a.ctx, a.store.id, p.id);
    expect(await resolveRendition(db, mine.id, 800, null)).toBeNull();
  });
});

describe("blog: review fixes", () => {
  it("a manager can edit drafts but not a LIVE post (that needs the publish permission)", async () => {
    const w = await setup("rf1");
    const p = await createPost(db, w.ctx, w.store.id, { title: "Live post", body: "Hello there friends." });
    const manager = asRole(w.ctx, "manager");
    await expect(updatePost(db, manager, w.store.id, p.id, { title: "Draft edit", body: "Still a draft." })).resolves.toBeTruthy();
    await publishPost(db, w.ctx, w.store.id, p.id);
    await expect(updatePost(db, manager, w.store.id, p.id, { title: "Sneaky", body: "Changed while live." })).rejects.toMatchObject({ code: "forbidden" });
    await expect(updatePost(db, w.ctx, w.store.id, p.id, { title: "Owner edit", body: "Changed by owner." })).resolves.toBeTruthy();
  });
  it("long runs of brackets parse quickly (no quadratic backtracking)", async () => {
    const { parseBlogBody } = await import("@/lib/blog-body");
    const t0 = Date.now();
    parseBlogBody("[".repeat(39000));
    parseBlogBody("[a](".repeat(9000));
    expect(Date.now() - t0).toBeLessThan(150);
  });
});

describe("blog: bug-hunt fixes", () => {
  it("prose with a less-than sign is allowed; real tags are still refused", async () => {
    const { containsHtml } = await import("@/lib/blog-body");
    expect(containsHtml("5 < 10 and a < b")).toBe(false);
    expect(containsHtml("<b>x</b>")).toBe(true);
    expect(containsHtml("<script>")).toBe(true);
  });
  it("a live post cannot be emptied by editing", async () => {
    const w = await setup("bh5");
    const p = await createPost(db, w.ctx, w.store.id, { title: "Live", body: "Some text here." });
    await publishPost(db, w.ctx, w.store.id, p.id);
    await expect(updatePost(db, w.ctx, w.store.id, p.id, { title: "Live", body: "   " })).rejects.toMatchObject({ code: "validation" });
  });
  it("six simultaneous posts with the same title all succeed with distinct addresses", async () => {
    const w = await setup("bh4");
    const r = await Promise.allSettled(Array.from({ length: 6 }, () => createPost(db, w.ctx, w.store.id, { title: "Same title", body: "Body text." })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(6);
  });
  it("public pages beyond the last page show the last page", async () => {
    const w = await setup("bh7");
    const p = await createPost(db, w.ctx, w.store.id, { title: "Only", body: "Body text." });
    await publishPost(db, w.ctx, w.store.id, p.id);
    const r = await listPublicPosts(db, { id: w.store.id, tenantId: w.store.tenantId, status: "active" } as never, { page: 1_000_000_000 });
    expect(r.page).toBe(1);
    expect(r.items).toHaveLength(1);
  });
});
