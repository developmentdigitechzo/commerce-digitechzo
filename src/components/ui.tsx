import Link from "next/link";
import { Children, cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "md" | "sm";

const variants: Record<Variant, string> = {
  primary: "bg-navy-900 text-white hover:bg-navy-800 disabled:bg-graphite-300",
  secondary: "bg-white text-graphite-900 border border-graphite-300 hover:bg-graphite-100 disabled:text-graphite-500",
  ghost: "text-graphite-700 hover:bg-graphite-100",
  danger: "bg-white text-danger-700 border border-danger-700/40 hover:bg-danger-50",
};

/** 44px touch target below md, 40px (md) / 32px (sm) from md up. */
const sizes: Record<Size, string> = {
  md: "min-h-11 px-4 md:min-h-10",
  sm: "min-h-11 px-3 md:min-h-8",
};

export const buttonClass = (variant: Variant = "primary", extra?: string, size: Size = "md") =>
  cx(
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed",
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

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx("rounded-[var(--radius-card)] border border-graphite-200 bg-white", className)}>{children}</section>;
}

/** Section heading used inside cards and pages (one size everywhere). */
export function SectionTitle({ children, icon, className }: { children: ReactNode; icon?: IconName; className?: string }) {
  return (
    <h2 className={cx("flex items-center gap-2 text-sm font-semibold text-navy-900", className)}>
      {icon && <Icon name={icon} size="sm" className="text-graphite-500" />}
      {children}
    </h2>
  );
}

export interface Crumb {
  label: string;
  href?: string;
}

export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-1.5">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-graphite-500">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1">
              {c.href && !last ? (
                <Link href={c.href} className="inline-flex min-h-11 items-center rounded hover:text-graphite-900 hover:underline md:min-h-6">
                  {c.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className={cx("truncate", last && "text-graphite-700")}>
                  {c.label}
                </span>
              )}
              {!last && <Icon name="separator" size="sm" className="text-graphite-300" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Compact page header: optional breadcrumb, title, at most one primary action. `description`/`eyebrow` remain for compatibility. */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  breadcrumb,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: Crumb[];
}) {
  return (
    <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumb && <Breadcrumb items={breadcrumb} />}
        {eyebrow && <div className="mb-0.5 text-xs font-medium text-graphite-500">{eyebrow}</div>}
        <h1 className="break-words text-xl font-semibold tracking-tight text-navy-900">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-graphite-700">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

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
        <p id={hintId} className="text-xs text-graphite-500">
          {hint}
        </p>
      )}
      {errorId && (
        <p id={errorId} className="text-xs font-medium text-danger-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const inputClass = (invalid?: boolean) =>
  cx(
    "min-h-11 w-full rounded-md border bg-white px-3 text-base text-graphite-900 placeholder:text-graphite-500 md:min-h-10 md:text-sm",
    invalid ? "border-danger-700" : "border-graphite-400 focus:border-accent-600",
  );

/** aria-describedby is supplied by <Field> (or the caller) so it never points at an id that is not rendered. */
export function Input({ invalid, name, ...props }: ComponentProps<"input"> & { invalid?: boolean; name: string }) {
  return <input id={name} name={name} aria-invalid={invalid || undefined} className={inputClass(invalid)} {...props} />;
}

export function Select({ invalid, name, ...props }: ComponentProps<"select"> & { invalid?: boolean; name: string }) {
  return <select id={name} name={name} aria-invalid={invalid || undefined} className={inputClass(invalid)} {...props} />;
}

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
    danger: "border-danger-700/30 bg-danger-50 text-danger-700",
    warning: "border-warning-700/30 bg-warning-50 text-warning-700",
    success: "border-success-700/30 bg-success-50 text-success-700",
    info: "border-info-700/30 bg-info-50 text-info-700",
  } as const;
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cx("rounded-md border px-3 py-2.5 text-sm", tones[tone])}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={title ? "mt-0.5" : undefined}>{children}</div>
    </div>
  );
}

/** Concise empty state: what is missing plus one next action. `body` and `icon` are optional. */
export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: IconName }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-graphite-300 bg-white px-6 py-10 text-center">
      {icon && (
        <span className="flex h-10 w-10 items-center justify-center rounded-md bg-graphite-100 text-graphite-700">
          <Icon name={icon} size="lg" />
        </span>
      )}
      <h2 className="text-base font-semibold text-navy-900">{title}</h2>
      {body && <p className="max-w-sm text-sm text-graphite-700">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-graphite-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-graphite-900">{children}</dd>
    </div>
  );
}

/** Native progressive-disclosure expander (keyboard accessible, no JS). */
export function Disclosure({ summary, children, className }: { summary: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={cx("group rounded-md border border-graphite-200 bg-white", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-10 [&::-webkit-details-marker]:hidden">
        <span>{summary}</span>
        <Icon name="expand" size="sm" className="text-graphite-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-graphite-200 px-3 py-3 text-sm text-graphite-700">{children}</div>
    </details>
  );
}

/** Table primitives: sentence-case headers, consistent padding. Wrap in <TableWrap> for horizontal scroll. */
export function TableWrap({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("overflow-x-auto", className)}>{children}</div>;
}
export const tableClass = "w-full text-left text-sm";
export const theadClass = "border-b border-graphite-200 bg-graphite-50 text-xs text-graphite-500";
export const thClass = "px-4 py-2.5 font-medium";
export const tdClass = "px-4 py-3";

/** Loading placeholder block (use aria-hidden parents; pair with a visible status where relevant). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx("animate-pulse rounded-md bg-graphite-200", className)} />;
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 whitespace-nowrap font-semibold tracking-tight", className)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6">
        <rect x="2" y="2" width="20" height="20" rx="6" className="fill-navy-900" />
        <circle cx="9" cy="12" r="3" className="fill-accent-500" />
        <circle cx="15" cy="12" r="3" fill="none" stroke="white" strokeWidth="1.8" />
      </svg>
      <span>
        DigiTechzo <span className="font-normal text-graphite-500">Commerce</span>
      </span>
    </span>
  );
}
