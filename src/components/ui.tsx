import Link from "@/components/link";
import { Children, cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Icon, StatusGlyph, type IconName } from "./icons";
import { Scene } from "./art";
import { PageBand, PageScene } from "./page-band";
import type { SceneName } from "@/lib/page-look";

/*
 * Shared admin primitives (docs/DESIGN.md §d). Export names and props are a contract used across modules:
 * restyle freely, never rename or remove. Tokens live in src/app/globals.css.
 */

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ Buttons */

type Variant = "primary" | "secondary" | "ghost" | "danger" | "danger-solid" | "accent";
type Size = "md" | "sm" | "lg";

const variants: Record<Variant, string> = {
  primary:
    "bg-navy-900 text-white shadow-e1 hover:bg-navy-800 active:bg-navy-950 disabled:bg-graphite-100 disabled:text-graphite-500 disabled:shadow-none aria-disabled:bg-graphite-100 aria-disabled:text-graphite-500",
  secondary:
    "bg-white text-graphite-900 border border-graphite-300 shadow-e1 hover:bg-graphite-50 hover:border-graphite-400 active:bg-graphite-100 disabled:bg-graphite-50 disabled:text-graphite-500 disabled:shadow-none",
  ghost: "text-graphite-700 hover:bg-graphite-100 hover:text-graphite-900 active:bg-graphite-150 disabled:text-graphite-500",
  danger:
    "bg-white text-danger-700 border border-danger-700/35 shadow-e1 hover:bg-danger-50 active:bg-danger-100 disabled:text-graphite-500 disabled:border-graphite-200",
  "danger-solid": "bg-danger-700 text-white shadow-e1 hover:bg-danger-600 active:bg-danger-700 disabled:bg-graphite-100 disabled:text-graphite-500",
  accent: "bg-accent-700 text-white shadow-e1 hover:bg-accent-600 active:bg-accent-700 disabled:bg-graphite-100 disabled:text-graphite-500",
};

/** 44px touch target below md; 40px (md) / 32px (sm) / 48px (lg) from md up. */
const sizes: Record<Size, string> = {
  md: "min-h-11 px-4 text-sm md:min-h-10",
  sm: "min-h-11 px-3 text-sm md:min-h-8 md:text-[0.8125rem]",
  lg: "min-h-12 px-6 text-[0.9375rem]",
};

export const buttonClass = (variant: Variant = "primary", extra?: string, size: Size = "md") =>
  cx(
    "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-control)] font-medium tracking-[-0.005em]",
    "transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-spring active:scale-[0.96] disabled:cursor-not-allowed disabled:active:scale-100",
    sizes[size],
    variants[variant],
    extra,
  );

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, className, size)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, className, size)} {...props} />;
}

/** Square icon-only button. `label` is required: it is the accessible name and the hover tooltip. */
export function IconButton({
  icon,
  label,
  variant = "ghost",
  className,
  ...props
}: Omit<ComponentProps<"button">, "children"> & { icon: IconName; label: string; variant?: "ghost" | "secondary" }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={buttonClass(variant, cx("w-11 px-0 md:w-10", className), "md")}
      {...props}
    >
      <Icon name={icon} />
    </button>
  );
}

/* ------------------------------------------------------------------ Surfaces */

/** Resting surface: white, hairline border, e1 shadow, 12px radius. Never nest cards. */
export function Card({ className, children, as = "section" }: { className?: string; children: ReactNode; as?: "section" | "div" | "article" }) {
  const Tag = as;
  return <Tag className={cx("rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1", className)}>{children}</Tag>;
}

/** Card header row: title (+ optional description) on the left, actions on the right. */
export function CardHeader({
  title,
  description,
  icon,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-wrap items-start justify-between gap-3 border-b border-graphite-200 px-5 py-4", className)}>
      <div className="min-w-0">
        <SectionTitle icon={icon}>{title}</SectionTitle>
        {description && <p className="mt-1 text-sm text-graphite-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("px-5 py-4", className)}>{children}</div>;
}

export function CardFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cx("flex flex-wrap items-center justify-end gap-2 rounded-b-[var(--radius-card)] border-t border-graphite-200 bg-graphite-50/70 px-5 py-3", className)}>
      {children}
    </div>
  );
}

/** Page section with an optional heading row (no card chrome). */
export function Section({
  title,
  description,
  actions,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cx("mb-8", className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-title text-graphite-900">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-graphite-500">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Section heading used inside cards and pages (one size everywhere). */
export function SectionTitle({ children, icon, className }: { children: ReactNode; icon?: IconName; className?: string }) {
  return (
    <h2 className={cx("flex items-center gap-2 text-[0.9375rem] font-semibold leading-6 tracking-[-0.01em] text-graphite-900", className)}>
      {icon && (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-hue-soft text-hue-ink">
          <Icon name={icon} size="sm" />
        </span>
      )}
      {children}
    </h2>
  );
}

/** Horizontal bar for filters/search above a list. Wraps on small screens. */
export function Toolbar({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("mb-4 flex flex-wrap items-end gap-2 sm:gap-3", className)}>{children}</div>;
}

/* ------------------------------------------------------------------ Navigation helpers */

export interface Crumb {
  label: string;
  href?: string;
}

export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <ol className="flex flex-wrap items-center gap-1 text-[0.8125rem] text-graphite-600">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className={cx("flex min-w-0 items-center gap-1", last && items.length > 1 && "max-sm:sr-only")}>
              {c.href && !last ? (
                <Link
                  href={c.href}
                  className="inline-flex min-h-11 items-center rounded-md px-0.5 transition-colors duration-150 hover:text-graphite-900 md:min-h-6"
                >
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cx("truncate", last && "font-medium text-graphite-700")}>
                  {c.label}
                </span>
              )}
              {!last && <Icon name="separator" size="sm" className={cx("text-graphite-500", i === items.length - 2 && "max-sm:hidden")} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * Page header: optional breadcrumb, eyebrow/meta, title, one short description, actions on the right
 * (primary last). `description`/`eyebrow` remain for compatibility; `meta` sits beside the title (status badge).
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  breadcrumb,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: Crumb[];
  meta?: ReactNode;
}) {
  return (
    <PageBand>
      <div className="min-w-0 sm:min-h-16 sm:pr-48">
        {breadcrumb && <Breadcrumb items={breadcrumb} />}
        {eyebrow && <div className="mb-1 flex items-center gap-1.5 text-[0.8125rem] font-medium text-hue-ink">{eyebrow}</div>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-24 sm:pr-0">
          <h1 className="break-words text-title-lg font-bold text-navy-900 sm:text-[2rem] sm:leading-10">{title}</h1>
          {meta}
        </div>
        {description && <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-6 text-graphite-700">{description}</p>}
      </div>
      {actions && <div className="mt-4 flex flex-wrap gap-2 sm:pr-48">{actions}</div>}
    </PageBand>
  );
}

/** Routed tabs (links). Active tab gets aria-current="page". Scrolls horizontally on small screens. */
export function Tabs({ items, label = "Sections", className }: { items: { href: string; label: string; active?: boolean; count?: number }[]; label?: string; className?: string }) {
  return (
    <nav aria-label={label} className={cx("-mx-4 mb-6 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0", className)}>
      <ul className="flex min-w-max gap-1 border-b border-graphite-200">
        {items.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={cx(
                "relative inline-flex min-h-11 items-center gap-2 px-3 text-sm font-medium transition-colors duration-150",
                "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors",
                t.active ? "text-navy-900 after:bg-navy-900" : "text-graphite-500 hover:text-graphite-900 after:bg-transparent",
              )}
            >
              {t.label}
              {t.count !== undefined && <span className="tabular rounded-full bg-graphite-100 px-1.5 text-xs text-graphite-600">{t.count}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Segmented control made of links (view switcher). Selected segment carries aria-current. */
export function SegmentedControl({ items, label, className }: { items: { href: string; label: string; active?: boolean }[]; label: string; className?: string }) {
  return (
    <nav aria-label={label} className={cx("inline-flex max-w-full overflow-x-auto rounded-[var(--radius-control)] bg-graphite-100 p-1 scrollbar-none", className)}>
      {items.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          aria-current={s.active ? "page" : undefined}
          className={cx(
            "inline-flex min-h-10 items-center whitespace-nowrap rounded-md px-3 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 md:min-h-8",
            s.active ? "bg-white text-graphite-900 shadow-e1" : "text-graphite-600 hover:text-graphite-900",
          )}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** Filter chip (link). Selected chip is filled navy with aria-current. 44px touch / 36px fine. */
export function Chip({ href, active, children }: { href: string; active?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cx(
        "inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors duration-150 md:min-h-9",
        active ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:border-graphite-400 hover:bg-graphite-50",
      )}
    >
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ Forms */

export function Field({
  label,
  name,
  error,
  hint,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const hintId = hint && !error ? `${name}-hint` : undefined;
  const errorId = error ? `${name}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  // Wire aria-describedby only to ids that are actually rendered below.
  const control = Children.map(children, (child) => {
    if (!describedBy || !isValidElement(child)) return child;
    const props = (child as ReactElement<{ "aria-describedby"?: string }>).props;
    const merged = [props["aria-describedby"], describedBy].filter(Boolean).join(" ");
    return cloneElement(child as ReactElement<{ "aria-describedby"?: string }>, { "aria-describedby": merged });
  });
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium text-graphite-900">
        {label}
      </label>
      {control}
      {hintId && (
        <p id={hintId} className="text-[0.8125rem] leading-5 text-graphite-500">
          {hint}
        </p>
      )}
      {errorId && (
        <p id={errorId} className="flex items-start gap-1.5 text-[0.8125rem] font-medium leading-5 text-danger-700" role="alert">
          <StatusGlyph icon="alert" className="mt-0.5" />
          {error}
        </p>
      )}
    </div>
  );
}

/** Controls: 44px / 16px text on touch widths (no iOS zoom), 40px / 14px from md. Border graphite-400 = 3.4:1 (WCAG 1.4.11). */
export const inputClass = (invalid?: boolean) =>
  cx(
    "min-h-11 w-full rounded-[var(--radius-control)] border bg-white px-3 text-base text-graphite-900 shadow-[inset_0_1px_1px_rgb(11_27_51/0.03)] placeholder:text-graphite-500 md:min-h-10 md:text-sm",
    "transition-[border-color,box-shadow] duration-150 ease-standard focus:outline-none focus-visible:outline-none focus:ring-4",
    "disabled:cursor-not-allowed disabled:bg-graphite-100 disabled:text-graphite-500",
    invalid
      ? "border-danger-700 focus:ring-danger-700/15"
      : "border-graphite-400 hover:border-graphite-500 focus:border-accent-600 focus:ring-accent-600/20",
  );

/** aria-describedby is supplied by <Field> (or the caller) so it never points at an id that is not rendered. */
export function Input({ invalid, name, ...props }: ComponentProps<"input"> & { invalid?: boolean; name: string }) {
  return <input id={name} name={name} aria-invalid={invalid || undefined} className={inputClass(invalid)} {...props} />;
}

export function Select({ invalid, name, ...props }: ComponentProps<"select"> & { invalid?: boolean; name: string }) {
  return <select id={name} name={name} aria-invalid={invalid || undefined} className={cx(inputClass(invalid), "pr-8")} {...props} />;
}

export function Textarea({ invalid, name, className, ...props }: ComponentProps<"textarea"> & { invalid?: boolean; name: string }) {
  return (
    <textarea
      id={name}
      name={name}
      rows={4}
      aria-invalid={invalid || undefined}
      className={cx(inputClass(invalid), "py-2.5 leading-6 [resize:vertical]", className)}
      {...props}
    />
  );
}

/**
 * Switch for instant-effect or form boolean settings. Native checkbox with role="switch" (form-submittable,
 * keyboard: Space). The whole row (label included) is the 44px target.
 */
export function Switch({
  name,
  label,
  description,
  ...props
}: Omit<ComponentProps<"input">, "type" | "role"> & { name: string; label: ReactNode; description?: ReactNode }) {
  const id = props.id ?? name;
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start justify-between gap-4 py-1">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-graphite-900">{label}</span>
        {description && <span className="mt-0.5 block text-[0.8125rem] leading-5 text-graphite-500">{description}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input
          id={id}
          name={name}
          type="checkbox"
          role="switch"
          className="peer h-6 w-11 cursor-pointer appearance-none rounded-full bg-graphite-300 transition-colors duration-200 ease-standard checked:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"
          {...props}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-e2 transition-transform duration-200 ease-standard peer-checked:translate-x-5"
        />
      </span>
    </label>
  );
}

/**
 * Form action bar. On phones it sticks to the bottom of the screen above the tab bar (primary action always in
 * thumb reach, full width); from md it is a normal right-aligned row.
 */
export function StickyActions({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-5 flex flex-col gap-2 border-t border-graphite-200 bg-white/90 px-5 py-3 backdrop-blur-xl [&_button]:w-full",
        "md:static md:mx-0 md:flex-row md:justify-end md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none md:[&_button]:w-auto",
        className,
      )}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ Feedback */

const alertIcon = { danger: "error", warning: "warning", success: "success", info: "info" } as const;

export function Alert({
  tone = "danger",
  title,
  children,
}: {
  tone?: "danger" | "warning" | "success" | "info";
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    danger: "border-danger-700/20 bg-danger-50 text-danger-700",
    warning: "border-warning-700/20 bg-warning-50 text-warning-700",
    success: "border-success-700/20 bg-success-50 text-success-700",
    info: "border-info-700/20 bg-info-50 text-info-700",
  } as const;
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("flex gap-2.5 rounded-[var(--radius-control)] border px-3.5 py-3 text-sm", tones[tone])}>
      <Icon name={alertIcon[tone]} className="mt-px" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        <div className={title ? "mt-0.5" : undefined}>{children}</div>
      </div>
    </div>
  );
}

/** Neutral label badge (non-status: "Planned", "Required", counts). Status uses <StatusBadge>. */
export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "neutral" | "accent" | "info" | "success" | "warning" | "danger" | "outline";
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: "bg-graphite-100 text-graphite-700",
    accent: "bg-accent-50 text-accent-700",
    info: "bg-info-50 text-info-700",
    success: "bg-success-50 text-success-700",
    warning: "bg-warning-50 text-warning-700",
    danger: "bg-danger-50 text-danger-700",
    outline: "border border-graphite-300 text-graphite-700",
  } as const;
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}

const sceneForIcon: Partial<Record<IconName, SceneName>> = {
  orders: "orders",
  cart: "orders",
  products: "products",
  categories: "products",
  inventory: "count",
  checklist: "count",
  customers: "customers",
  audience: "customers",
  team: "customers",
  star: "customers",
  shipping: "delivery",
  address: "delivery",
  analytics: "money",
  billing: "money",
  activity: "money",
  ai: "ai",
  integrations: "connect",
  webhook: "connect",
  developers: "connect",
  settings: "settings",
  docs: "writing",
  page: "writing",
  globe: "globe",
  search: "globe",
};

/** Empty state: what is missing plus one next action. `body` and `icon` are optional. */
export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: IconName }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-graphite-200 bg-white px-6 py-12 text-center shadow-e1 sm:py-14">
      {icon && sceneForIcon[icon] ? <Scene name={sceneForIcon[icon]} className="mb-1 h-28 animate-pop" /> : <PageScene className="mb-1 h-28 animate-pop" />}
      <h2 className="text-title text-navy-900">{title}</h2>
      {body && <p className="max-w-md text-sm leading-6 text-graphite-600">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** KPI tile. `value` null/undefined shows an honest "Not measured" (never a fake zero). */
export function StatTile({
  label,
  value,
  hint,
  icon,
  emptyLabel = "Not measured",
  className,
}: {
  label: string;
  value: ReactNode | null | undefined;
  hint?: ReactNode;
  icon?: IconName;
  emptyLabel?: string;
  className?: string;
}) {
  const empty = value === null || value === undefined;
  return (
    <div
      className={cx(
        "group/tile relative flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-card)] bg-hue-soft p-4 transition-transform duration-300 ease-spring hover:-translate-y-1 sm:p-5",
        className,
      )}
    >
      <span aria-hidden="true" className="absolute -bottom-6 -right-6 h-20 w-20 rounded-full bg-hue opacity-25 transition-transform duration-500 ease-spring group-hover/tile:scale-125" />
      <dt className="relative flex items-center gap-1.5 text-[0.8125rem] font-semibold text-hue-ink">
        {icon && <Icon name={icon} size="sm" />}
        {label}
      </dt>
      <dd className={cx("relative mt-1 tabular", empty ? "text-sm font-medium text-graphite-700" : "break-words text-2xl font-bold tracking-[-0.03em] text-navy-900 sm:text-[2rem] sm:leading-10")}>
        {empty ? emptyLabel : value}
      </dd>
      {hint && <dd className="relative mt-1 text-xs text-graphite-700">{hint}</dd>}
    </div>
  );
}

const TILE_HUES = ["hue-coral", "hue-marigold", "hue-violet", "hue-green", "hue-sky", "hue-pink"];

/** Grid of StatTiles: two across on phones, one hue per tile. */
export function StatGroup({ children, className }: { children: ReactNode; className?: string }) {
  const tiles = Children.toArray(children);
  return (
    <dl className={cx("stagger grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] sm:gap-4", className)}>
      {tiles.map((t, i) => (
        <div key={i} className={cx("grid", TILE_HUES[i % TILE_HUES.length], tiles.length % 2 === 1 && i === tiles.length - 1 && "col-span-2 sm:col-span-1")}>
          {t}
        </div>
      ))}
    </dl>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] font-medium text-graphite-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-graphite-900">{children}</dd>
    </div>
  );
}

/** Native progressive-disclosure expander (keyboard accessible, no JS). */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={cx("group rounded-[var(--radius-control)] border border-graphite-200 bg-white", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--radius-control)] px-3.5 text-sm font-medium text-graphite-900 transition-colors duration-150 hover:bg-graphite-50 md:min-h-10 [&::-webkit-details-marker]:hidden">
        <span>{summary}</span>
        <Icon name="expand" size="sm" className="text-graphite-500 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="border-t border-graphite-200 px-3.5 py-3 text-sm text-graphite-700">{children}</div>
    </details>
  );
}

/** Progress bar from a real total only (never invented). */
export function Progress({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div className={className}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className="h-1.5 w-full overflow-hidden rounded-full bg-graphite-150"
      >
        <div className="h-full rounded-full bg-accent-600 transition-[width] duration-300 ease-standard" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Numbered stepper. Done = check, current = navy + aria-current="step", upcoming = outline. Compact text below sm. */
export function Stepper({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  return (
    <nav aria-label="Progress" className={cx("mb-6", className)}>
      <p className="mb-2 text-[0.8125rem] font-medium text-graphite-500 sm:hidden">
        Step {Math.min(current + 1, steps.length)} of {steps.length}: {steps[Math.min(current, steps.length - 1)]}
      </p>
      <ol className="flex items-center gap-2">
        {steps.map((s, i) => {
          const state = i < current ? "done" : i === current ? "current" : "upcoming";
          return (
            <li key={s} aria-current={state === "current" ? "step" : undefined} className="flex min-w-0 flex-1 items-center gap-2">
              <span
                className={cx(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular",
                  state === "done" && "bg-accent-700 text-white",
                  state === "current" && "bg-navy-900 text-white ring-4 ring-navy-900/10",
                  state === "upcoming" && "border border-graphite-300 bg-white text-graphite-500",
                )}
              >
                {state === "done" ? <Icon name="check" size="sm" /> : i + 1}
                <span className="sr-only">{state === "done" ? " (completed)" : state === "current" ? " (current)" : ""}</span>
              </span>
              <span className={cx("hidden truncate text-sm sm:block", state === "current" ? "font-medium text-graphite-900" : "text-graphite-500")}>{s}</span>
              {i < steps.length - 1 && <span aria-hidden="true" className={cx("h-px min-w-4 flex-1", i < current ? "bg-accent-600" : "bg-graphite-200")} />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ------------------------------------------------------------------ Tables and lists */

/** Table primitives: sentence-case headers, consistent padding. Wrap in <TableWrap> for horizontal scroll. */
export function TableWrap({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("overflow-x-auto", className)}>{children}</div>;
}
export const tableClass = "w-full text-left text-sm [&_tbody_tr]:transition-colors [&_tbody_tr]:duration-150 [&_tbody_tr:hover]:bg-graphite-50/70";
export const theadClass = "border-b border-graphite-200 text-xs text-graphite-500";
export const thClass = "px-5 py-3 font-medium";
export const tdClass = "px-5 py-3.5";

export interface DataColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  /** On mobile cards: "title" (first line), "meta" (small line), "end" (right side) or "hide". Default "meta". */
  mobile?: "title" | "meta" | "end" | "hide";
  className?: string;
}

/**
 * Data table that becomes a stacked list of cards below md. Server-compatible (cells are render functions).
 * Wrap in <Card> for the surface.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  empty,
  testId,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption?: string;
  empty?: ReactNode;
  testId?: string;
}) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  const title = columns.find((c) => c.mobile === "title") ?? columns[0];
  const end = columns.filter((c) => c.mobile === "end");
  const meta = columns.filter((c) => c !== title && !end.includes(c) && c.mobile !== "hide");
  return (
    <div data-testid={testId}>
      <TableWrap className="hidden md:block">
        <table className={tableClass}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className={theadClass}>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cx(thClass, c.align === "right" && "text-right", c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-graphite-200">
            {rows.map((r) => (
              <tr key={rowKey(r)}>
                {columns.map((c) => (
                  <td key={c.key} className={cx(tdClass, c.align === "right" && "text-right tabular", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="divide-y divide-graphite-200 md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)} className="flex min-h-14 items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-graphite-900">{title!.cell(r)}</div>
              {meta.map((c) => (
                <div key={c.key} className="mt-0.5 text-[0.8125rem] text-graphite-500">
                  <span className="sr-only">{c.header}: </span>
                  {c.cell(r)}
                </div>
              ))}
            </div>
            {end.length > 0 && (
              <div className="flex shrink-0 flex-col items-end gap-1 text-sm tabular">
                {end.map((c) => (
                  <div key={c.key}>{c.cell(r)}</div>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whole-row link for lists (56px min height, chevron). */
export function ListRow({ href, title, meta, end }: { href: string; title: ReactNode; meta?: ReactNode; end?: ReactNode }) {
  return (
    <Link href={href} className="group flex min-h-14 items-center gap-3 px-5 py-3 transition-colors duration-150 hover:bg-graphite-50">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-graphite-900">{title}</span>
        {meta && <span className="mt-0.5 block truncate text-[0.8125rem] text-graphite-500">{meta}</span>}
      </span>
      {end && <span className="shrink-0">{end}</span>}
      <Icon name="separator" size="sm" className="shrink-0 text-graphite-400 transition-transform duration-150 group-hover:translate-x-0.5" />
    </Link>
  );
}

/* ------------------------------------------------------------------ Loading */

/** Loading placeholder block (use aria-hidden parents; pair with a visible status where relevant). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx("animate-pulse rounded-md bg-graphite-150", className)} />;
}

/** Skeleton for a list/table card while data loads. Announces "Loading <label>" to assistive tech. */
export function SkeletonList({ rows = 5, label = "content" }: { rows?: number; label?: string }) {
  return (
    <Card>
      <span role="status" className="sr-only">
        Loading {label}
      </span>
      <div aria-hidden="true" className="divide-y divide-graphite-200">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3 w-1/5" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Full page placeholder: header + stat strip + list. */
export function PageSkeleton({ label = "page" }: { label?: string }) {
  return (
    <div>
      <div aria-hidden="true" className="mb-8 space-y-3">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-8 w-64" />
      </div>
      <SkeletonList label={label} />
    </div>
  );
}

/* ------------------------------------------------------------------ Brand */

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className={cx("h-7 w-7 shrink-0", className)}>
      <rect x="1" y="1" width="30" height="30" rx="8.5" className="fill-navy-900" />
      <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="none" stroke="white" strokeOpacity="0.08" />
      <circle cx="12.5" cy="16" r="4.25" className="fill-accent-500" />
      <circle cx="19.5" cy="16" r="4.25" fill="none" stroke="white" strokeWidth="2.1" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5 whitespace-nowrap text-[0.975rem] font-semibold tracking-[-0.015em]", className)}>
      <LogoMark />
      <span>
        DigiTechzo <span className="font-normal text-graphite-500">Commerce</span>
      </span>
    </span>
  );
}
