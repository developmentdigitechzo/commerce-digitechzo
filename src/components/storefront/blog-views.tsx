import Link from "@/components/link";
import type { ReactNode } from "react";
import { parseBlogBody, readingMinutes, type Inline } from "@/lib/blog-body";
import type { PublicPostCard, PublicPostFull } from "@/server/modules/blog";
import type { SfContext } from "./parts";
import { EmptyState, PageTitle, SfImage, Squiggle } from "./parts";
import { ProductArt } from "./product-art";

const dateOf = (d: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);

/** Inline tokens as React elements: text is escaped by React, links are http(s) only (checked by the parser). */
function Inlines({ items }: { items: Inline[] }): ReactNode {
  return items.map((x, i) => {
    if (x.t === "strong") return <strong key={i}>{x.text}</strong>;
    if (x.t === "em") return <em key={i}>{x.text}</em>;
    if (x.t === "link")
      return (
        <a key={i} href={x.href} rel="noopener noreferrer nofollow" className="underline underline-offset-2">
          {x.text}
        </a>
      );
    return x.text;
  });
}

export function BlogBody({ body }: { body: string }) {
  return (
    <div className="space-y-5 text-[1.0625rem] leading-[1.75] text-sf-text" data-testid="blog-body">
      {parseBlogBody(body).map((b, i) => {
        switch (b.type) {
          case "h2":
            return <h2 key={i} className="pt-4 font-sf-display text-2xl text-sf-text"><Inlines items={b.inline} /></h2>;
          case "h3":
            return <h3 key={i} className="pt-2 font-sf-display text-xl text-sf-text"><Inlines items={b.inline} /></h3>;
          case "quote":
            return <blockquote key={i} className="rounded-sf bg-sf-surface px-6 py-5 font-sf-display text-xl leading-snug text-sf-text"><Inlines items={b.inline} /></blockquote>;
          case "ul":
            return <ul key={i} className="list-disc space-y-1 pl-6">{b.items.map((it, j) => <li key={j}><Inlines items={it} /></li>)}</ul>;
          case "ol":
            return <ol key={i} className="list-decimal space-y-1 pl-6">{b.items.map((it, j) => <li key={j}><Inlines items={it} /></li>)}</ol>;
          default:
            return <p key={i}><Inlines items={b.inline} /></p>;
        }
      })}
    </div>
  );
}

export function BlogListView({ ctx, items, page, totalPages }: { ctx: SfContext; items: PublicPostCard[]; page: number; totalPages: number }) {
  return (
    <section data-testid="blog-list">
      <PageTitle className="mb-6">Blog</PageTitle>
      {items.length === 0 ? (
        <EmptyState scene="blog" testId="blog-empty" title="No posts yet." body="Please check back soon." />
      ) : (
        <ul className="stagger grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((p, i) => {
            // The newest post leads the page like a magazine cover.
            const lead = i === 0 && page === 1;
            return (
              <li key={p.slug} data-testid="blog-card" className={lead ? "group relative grid items-center gap-5 sm:col-span-2 md:grid-cols-[1.4fr_1fr] md:gap-10 lg:col-span-3" : "group relative flex flex-col gap-4"}>
                <div aria-hidden="true" className="overflow-hidden rounded-[calc(var(--sf-radius)*1.2)] transition-transform duration-200 ease-spring group-active:scale-[.98] motion-reduce:transform-none">
                  {p.cover ? <SfImage image={p.cover} aspect="16 / 10" className="[&>img]:object-cover" sizes={lead ? "(min-width: 768px) 60vw, 100vw" : "(min-width: 1024px) 33vw, 100vw"} priority={lead} /> : <div className="aspect-[16/10]"><ProductArt name={p.title} /></div>}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-sf-accent-text"><time dateTime={p.publishedAt.toISOString()}>{dateOf(p.publishedAt)}</time></p>
                  <h2 className={`mt-1.5 break-words font-sf-display leading-tight text-sf-text ${lead ? "text-3xl sm:text-5xl" : "text-xl sm:text-2xl"}`}>
                    <Link href={ctx.href(`/blog/${p.slug}`)} className="hover:underline">{p.title}</Link>
                  </h2>
                  {p.excerpt && <p className="mt-2 leading-relaxed text-sf-muted">{p.excerpt}</p>}
                  <Link href={ctx.href(`/blog/${p.slug}`)} className="mt-3 inline-flex min-h-11 items-center rounded-full bg-sf-surface px-5 text-sm font-semibold text-sf-primary transition-transform duration-200 ease-spring active:scale-95">Read more<span className="sr-only">: {p.title}</span></Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {totalPages > 1 && (
        <nav aria-label="Blog pages" className="mt-8 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={ctx.href(`/blog?page=${page - 1}`)} className="inline-flex min-h-11 items-center underline">Newer posts</Link> : <span />}
          <span className="text-sf-muted">Page {page} of {totalPages}</span>
          {page < totalPages ? <Link href={ctx.href(`/blog?page=${page + 1}`)} className="inline-flex min-h-11 items-center underline">Older posts</Link> : <span />}
        </nav>
      )}
    </section>
  );
}

export function BlogPostView({ ctx, post, draft }: { ctx: SfContext; post: PublicPostFull; draft?: boolean }) {
  return (
    <article className="mx-auto max-w-2xl animate-rise-in" data-testid="blog-post">
      <Link href={ctx.href("/blog")} className="inline-flex min-h-11 items-center text-sm text-sf-muted underline sm:min-h-8">All posts</Link>
      <h1 className="mt-2 break-words font-sf-display text-4xl leading-[1.05] text-sf-text sm:text-6xl">{post.title}</h1>
      <p className="mt-4 text-sm font-medium text-sf-muted">
        {draft ? "Draft preview" : <time dateTime={post.publishedAt.toISOString()}>{dateOf(post.publishedAt)}</time>} · {readingMinutes(post.body)} min read
      </p>
      <Squiggle className="mb-7 mt-3" />
      {!post.cover && <div aria-hidden="true" className="mb-7 h-44 overflow-hidden rounded-[calc(var(--sf-radius)*1.2)] sm:h-64"><ProductArt name={post.title} /></div>}
      {post.cover && <div className="mb-7"><SfImage image={post.cover} size="free" sizes="(min-width: 672px) 672px, 100vw" priority /></div>}
      <BlogBody body={post.body} />
    </article>
  );
}

/** Article JSON-LD from real data only. */
export function articleJsonLd(args: { url: string | null; storeName: string; post: PublicPostFull; description: string }) {
  const { post } = args;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title.slice(0, 110),
    ...(args.description ? { description: args.description } : {}),
    datePublished: post.publishedAt.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    ...(post.cover ? { image: post.cover.src } : {}),
    author: { "@type": "Organization", name: args.storeName },
    publisher: { "@type": "Organization", name: args.storeName },
    ...(args.url ? { mainEntityOfPage: { "@type": "WebPage", "@id": args.url }, url: args.url } : {}),
  };
}
