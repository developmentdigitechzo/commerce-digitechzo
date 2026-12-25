import type { Metadata } from "next";
import { BRAND } from "@/content/marketing/site";
import type { MarketingPageContent, PageMeta } from "@/content/marketing/types";

/** Base URL for canonical and Open Graph links. Falls back to localhost so metadata never throws when APP_URL is unset. */
export function siteBaseUrl(): string {
  const raw = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" || u.protocol === "https:") return u.origin;
  } catch {
    // fall through
  }
  return "http://localhost:3000";
}

/** Page metadata: title, description, canonical, Open Graph and robots. Relative URLs resolve against the layout's metadataBase. */
export function pageMetadata(meta: PageMeta): Metadata {
  const fullTitle = `${meta.title} · ${BRAND.name}`;
  return {
    title: meta.title,
    description: meta.description,
    alternates: { canonical: meta.path },
    openGraph: { type: "website", siteName: BRAND.name, title: fullTitle, description: meta.description, url: meta.path },
    twitter: { card: "summary", title: fullTitle, description: meta.description },
    robots: meta.noindex ? { index: false, follow: false } : { index: true, follow: true },
  };
}

/** Serialises JSON-LD safely for an inline data script (`<` escaped so it can never close the tag). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** WebPage + BreadcrumbList, plus FAQPage when the page has questions. Only facts shown on the page are included. */
export function pageJsonLd(content: MarketingPageContent, base: string): Record<string, unknown>[] {
  const url = `${base}${content.meta.path}`;
  const trail = [{ href: "/", label: "Home" }, ...(content.parents ?? []), { href: content.meta.path, label: content.meta.title }];
  const out: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: content.meta.title,
      description: content.meta.description,
      url,
      isPartOf: { "@type": "WebSite", name: BRAND.name, url: `${base}/` },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.label, item: `${base}${t.href}` })),
    },
  ];
  const faqs = content.blocks.flatMap((b) => (b.kind === "faq" ? b.items : []));
  if (faqs.length > 0) {
    out.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return out;
}
