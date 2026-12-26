import Link from "@/components/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { checkLink } from "@/lib/design/link";
import type { DesignPack, SectionContent } from "@/lib/design/types";
import { moreLinkClass, PlaceholderTile, SfImage, Squiggle, sfOutline, sfPrimary, type SfContext, type SfImageData } from "../parts";
import type { HomeData } from "@/server/modules/home-data";

export const cx = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(" ");

/** Everything a section renderer needs. All data is real; sections receive nothing they could invent from. */
export interface R {
  ctx: SfContext;
  pack: DesignPack;
  data: HomeData;
  storeName: string;
}

export const H2_STYLE: CSSProperties = { fontSize: "var(--sf-fs-h2)", letterSpacing: "var(--sf-track-display)", lineHeight: 1.12 };
export const H1_STYLE: CSSProperties = { fontSize: "var(--sf-fs-hero)", letterSpacing: "var(--sf-track-display)", lineHeight: 1.04 };
export const LABEL_STYLE: CSSProperties = { letterSpacing: "var(--sf-track-label)" };

/** Small label text (store name above a headline, "New" tags). Uppercase only when the pack says so. */
export function Label({ pack, children, className }: { pack: DesignPack; children: ReactNode; className?: string }) {
  return (
    <span className={cx("block text-xs font-medium text-sf-accent-text", pack.typography.labelUppercase && "uppercase", className)} style={LABEL_STYLE}>
      {children}
    </span>
  );
}

/** Section heading with an optional link on the right. Works for any section. */
export function Heading({ id, children, action, className }: { id: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("mb-5 flex items-end justify-between gap-4", className)}>
      <h2 id={id} className="font-sf-display text-sf-text" style={H2_STYLE}>
        {children}
        <Squiggle className="mt-1.5" />
      </h2>
      {action}
    </div>
  );
}

/**
 * A merchant-configured button. Internal destinations go through ctx.href so they work on the live store,
 * on a custom domain and in preview. The link was validated when saved; it is validated again here and
 * silently dropped if invalid (a stored value can never become a javascript: link).
 */
export function ConfiguredCta({ ctx, content, variant = "primary", className }: { ctx: SfContext; content: SectionContent; variant?: "primary" | "outline" | "inverse" | "quiet"; className?: string }) {
  const label = content.ctaLabel?.trim();
  const raw = content.ctaHref?.trim();
  if (!label || !raw) return null;
  const check = checkLink(raw);
  if (!check.ok) return null;
  const cls = cx(
    variant === "primary" && sfPrimary,
    variant === "outline" && sfOutline,
    variant === "quiet" && moreLinkClass,
    variant === "inverse" && "inline-flex min-h-12 items-center justify-center gap-2 rounded-sf bg-sf-on-primary px-6 text-sm font-semibold text-sf-primary transition-transform duration-200 ease-spring active:scale-95 motion-reduce:transform-none",
    className,
  );
  const inner = (
    <>
      {label} <Icon name={check.external ? "external" : "next"} size="sm" className="transition-transform duration-200 ease-spring group-hover/more:translate-x-1" />
    </>
  );
  return check.external ? (
    <a href={check.href} className={cls} rel="noopener noreferrer">
      {inner}
    </a>
  ) : (
    <Link href={ctx.href(check.href)} className={cls}>
      {inner}
    </Link>
  );
}

/** Picture panel: the merchant's own photo when there is one, otherwise generated art with the initials. Never a fake photo. */
export function LetterPanel({ name, aspect = "4 / 5", large = false, className, image }: { name: string; aspect?: string; large?: boolean; className?: string; image?: SfImageData | null }) {
  if (image) return <SfImage image={image} aspect={aspect} sizes={large ? "(min-width: 768px) 40vw, 100vw" : "(min-width: 768px) 25vw, 50vw"} className={className} />;
  return <PlaceholderTile name={name} aspect={aspect} size={large ? "hero" : "card"} className={className} />;
}

/** Wrapper that adds the section id, labelling and a stable test hook. */
export function SectionBox({ type, variant, labelledBy, children, className }: { type: string; variant: string; labelledBy?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={labelledBy} data-testid={`home-section-${type}`} data-variant={variant} className={cx(type !== "hero" && "reveal", className)}>
      {children}
    </section>
  );
}
