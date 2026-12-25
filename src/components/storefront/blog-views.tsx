import Link from "next/link";
import type { ReactNode } from "react";
import { parseBlogBody, readingMinutes, type Inline } from "@/lib/blog-body";
import type { PublicPostCard, PublicPostFull } from "@/server/modules/blog";
import type { SfContext } from "./parts";
import { SfImage } from "./parts";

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
    <div className="space-y-4 text-base leading-relaxed text-sf-text" data-testid="blog-body">
      {parseBlogBody(body).map((b, i) => {
        switch (b.type) {
          case "h2":
            return <h2 key={i} className="pt-4 font-sf-display text-2xl text-sf-text"><Inlines items={b.inline} /></h2>;
          case "h3":
            return <h3 key={i} className="pt-2 font-sf-display text-xl text-sf-text"><Inlines items={b.inline} /></h3>;
          case "quote":
            return <blockquote key={i} className="border-l-4 border-sf-accent pl-4 italic text-sf-muted"><Inlines items={b.inline} /></blockquote>;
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
    <section className="mx-auto max-w-3xl" data-testid="blog-list">
      <h1 className="font-sf-display text-3xl text-sf-text sm:text-4xl">Blog</h1>
      <span className="mb-6 mt-2 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      {items.length === 0 ? (
        <p className="text-sf-muted" data-testid="blog-empty">No posts yet. Please check back soon.</p>
      ) : (
        <ul className="space-y-8">
          {items.map((p) => (
            <li key={p.slug} data-testid="blog-card" className="flex flex-col gap-4 sm:flex-row">
              {p.cover && (
                <Link href={ctx.href(`/blog/${p.slug}`)} className="block shrink-0 sm:w-56" tabIndex={-1} aria-hidden="true">
                  <SfImage image={p.cover} size="free" sizes="(min-width: 640px) 224px, 100vw" />
                </Link>
              )}
              <div className="min-w-0">
                <h2 className="font-sf-display text-xl text-sf-text sm:text-2xl">
                  <Link href={ctx.href(`/blog/${p.slug}`)} className="hover:underline">{p.title}</Link>
                </h2>
                <p className="mt-1 text-xs text-sf-muted"><time dateTime={p.publishedAt.toISOString()}>{dateOf(p.publishedAt)}</time></p>
                {p.excerpt && <p className="mt-2 text-sf-text">{p.excerpt}</p>}
                <Link href={ctx.href(`/blog/${p.slug}`)} className="mt-2 inline-flex min-h-11 items-center text-sm font-medium underline sm:min-h-8">Read more<span className="sr-only">: {p.title}</span></Link>
              </div>
            </li>
          ))}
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
    <article className="mx-auto max-w-2xl" data-testid="blog-post">
      <Link href={ctx.href("/blog")} className="inline-flex min-h-11 items-center text-sm text-sf-muted underline sm:min-h-8">All posts</Link>
      <h1 className="mt-2 font-sf-display text-3xl text-sf-text sm:text-4xl">{post.title}</h1>
      <p className="mt-2 text-xs text-sf-muted">
        {draft ? "Draft preview" : <time dateTime={post.publishedAt.toISOString()}>{dateOf(post.publishedAt)}</time>} · {readingMinutes(post.body)} min read
      </p>
      <span className="mb-6 mt-3 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      {post.cover && <div className="mb-6"><SfImage image={post.cover} size="free" sizes="(min-width: 672px) 672px, 100vw" priority /></div>}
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
