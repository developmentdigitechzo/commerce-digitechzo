import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { checkLink } from "@/lib/design/link";
import type { DesignPack, SectionContent } from "@/lib/design/types";
import { monogram, type SfContext } from "../parts";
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
    <div className={cx("mb-6 flex items-end justify-between gap-4", className)}>
      <h2 id={id} className="font-sf-display font-normal text-sf-text" style={H2_STYLE}>
        {children}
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
export function ConfiguredCta({ ctx, content, variant = "primary", className }: { ctx: SfContext; content: SectionContent; variant?: "primary" | "outline" | "inverse"; className?: string }) {
  const label = content.ctaLabel?.trim();
  const raw = content.ctaHref?.trim();
  if (!label || !raw) return null;
  const check = checkLink(raw);
  if (!check.ok) return null;
  const cls = cx(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-sf px-5 text-sm font-medium transition-colors motion-reduce:transition-none",
    variant === "primary" && "on-primary bg-sf-primary text-sf-on-primary hover:opacity-90",
    variant === "outline" && "border border-sf-primary text-sf-primary hover:bg-sf-surface",
    variant === "inverse" && "bg-sf-on-primary text-sf-primary hover:opacity-90",
    className,
  );
  const inner = (
    <>
      {label} <Icon name={check.external ? "external" : "next"} size="sm" />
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

/**
 * Typographic placeholder: there is no media library yet, so a panel shows the name's initials.
 * Never a fake photo. Replaced by the merchant's own image once media storage exists.
 */
export function LetterPanel({ name, aspect = "4 / 5", large = false, className }: { name: string; aspect?: string; large?: boolean; className?: string }) {
  return (
    <div className={cx("relative flex w-full items-center justify-center overflow-hidden rounded-sf border border-sf-border bg-sf-surface", className)} style={{ aspectRatio: aspect }} aria-hidden="true">
      <div className="absolute inset-2 rounded-sf border border-sf-accent/60" />
      <span className={cx("font-sf-display font-normal text-sf-accent-text/70", large ? "text-7xl sm:text-8xl" : "text-4xl sm:text-5xl")}>{monogram(name)}</span>
    </div>
  );
}

/** Wrapper that adds the section id, labelling and a stable test hook. */
export function SectionBox({ type, variant, labelledBy, children, className }: { type: string; variant: string; labelledBy?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={labelledBy} data-testid={`home-section-${type}`} data-variant={variant} className={className}>
      {children}
    </section>
  );
}
