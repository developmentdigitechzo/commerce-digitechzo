/**
 * Typed content model for the public marketing site. All visible copy lives in `src/content/marketing/*.ts`
 * (one module per page) so another language can be added later without touching components.
 *
 * Truthfulness (CLAUDE.md rules 4 and 9): every capability carries a status checked against the code (status.ts).
 */
import type { IconName } from "@/components/icons";

/** available = built and tested; early = works with stated limits; in_development = partly built, not usable yet; planned = not started. */
export type CapabilityStatus = "available" | "early" | "in_development" | "planned";

/** Framed, CSS-built illustrations of product screens (src/components/marketing/visuals.tsx). */
export type VisualId =
  | "orders"
  | "connection"
  | "checklist"
  | "chat"
  | "stock"
  | "api"
  | "domain"
  | "roles"
  | "template"
  | "dashboard";

export interface PageMeta {
  /** Absolute path on the platform host, e.g. "/features". */
  path: string;
  /** Short title; the root layout appends the product name. */
  title: string;
  description: string;
  /** Drafts and utility pages are kept out of search engines and the sitemap. */
  noindex?: boolean;
}

export interface HeroContent {
  eyebrow: string;
  title: string;
  lead: string;
  visual?: VisualId;
  /** Small honest note under the buttons, e.g. what is not available yet. */
  note?: string;
  /** Hide the two primary buttons in the hero (legal drafts, 404). */
  hideCtas?: boolean;
}

export interface FeatureItem {
  icon?: IconName;
  title: string;
  body: string;
  status?: CapabilityStatus;
  href?: string;
  linkLabel?: string;
}

export interface CapabilityRow {
  name: string;
  detail: string;
  status: CapabilityStatus;
}

export interface CapabilityGroup {
  id?: string;
  icon?: IconName;
  title: string;
  summary?: string;
  rows: CapabilityRow[];
}

export type ComparisonCell = string | { status: CapabilityStatus };

export type Block =
  | { kind: "featureGrid"; eyebrow?: string; title: string; intro?: string; columns?: 2 | 3; tone?: "plain" | "muted"; items: FeatureItem[] }
  | {
      kind: "split";
      eyebrow?: string;
      title: string;
      body: string;
      bullets?: { text: string; status?: CapabilityStatus }[];
      visual: VisualId;
      reverse?: boolean;
      tone?: "plain" | "muted";
      link?: { href: string; label: string };
    }
  | { kind: "steps"; eyebrow?: string; title: string; intro?: string; tone?: "plain" | "muted"; items: { title: string; body: string; status?: CapabilityStatus }[] }
  | { kind: "capabilities"; eyebrow?: string; title: string; intro?: string; tone?: "plain" | "muted"; showLegend?: boolean; groups: CapabilityGroup[] }
  | { kind: "comparison"; eyebrow?: string; title: string; intro?: string; tone?: "plain" | "muted"; caption: string; columns: string[]; rows: { label: string; cells: ComparisonCell[] }[] }
  | { kind: "faq"; title: string; intro?: string; tone?: "plain" | "muted"; items: { q: string; a: string }[] }
  | { kind: "prose"; title: string; tone?: "plain" | "muted"; paragraphs?: string[]; bullets?: string[]; placeholder?: string }
  | { kind: "notice"; title: string; body: string }
  | { kind: "document"; updated: string; sections: { title: string; paragraphs?: string[]; bullets?: string[] }[] }
  | { kind: "contactDetails"; title: string; intro?: string; emailLabel: string; phoneLabel: string; websiteLabel: string; officesLabel: string }
  | { kind: "code"; eyebrow?: string; title: string; body: string; tone?: "plain" | "muted"; code: string; codeLabel: string; link?: { href: string; label: string } };

export interface MarketingPageContent {
  meta: PageMeta;
  hero: HeroContent;
  blocks: Block[];
  /** Breadcrumb trail above the hero (parent pages only; the current page is added automatically). */
  parents?: { href: string; label: string }[];
}
