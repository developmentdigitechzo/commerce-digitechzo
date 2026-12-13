import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

type Variant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<Variant, string> = {
  primary: "bg-navy-900 text-white hover:bg-navy-800 disabled:bg-graphite-300",
  secondary: "bg-white text-graphite-900 border border-graphite-300 hover:bg-graphite-100 disabled:text-graphite-500",
  ghost: "text-graphite-700 hover:bg-graphite-100",
  danger: "bg-white text-danger-700 border border-danger-700/40 hover:bg-danger-50",
};

export const buttonClass = (variant: Variant = "primary", extra?: string) =>
  cx(
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed",
    variants[variant],
    extra,
  );

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={buttonClass(variant, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx("rounded-[var(--radius-card)] border border-graphite-200 bg-white", className)}>{children}</section>;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-medium uppercase tracking-wide text-graphite-500">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900 break-words">{title}</h1>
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
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium text-graphite-900">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${name}-hint`} className="text-xs text-graphite-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="text-xs font-medium text-danger-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export const inputClass = (invalid?: boolean) =>
  cx(
    "min-h-10 w-full rounded-lg border bg-white px-3 text-sm text-graphite-900 placeholder:text-graphite-500",
    invalid ? "border-danger-700" : "border-graphite-300 focus:border-accent-600",
  );

export function Input({ invalid, name, ...props }: ComponentProps<"input"> & { invalid?: boolean; name: string }) {
  return (
    <input
      id={name}
      name={name}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${name}-error` : `${name}-hint`}
      className={inputClass(invalid)}
      {...props}
    />
  );
}

export function Select({ invalid, name, ...props }: ComponentProps<"select"> & { invalid?: boolean; name: string }) {
  return (
    <select
      id={name}
      name={name}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? `${name}-error` : undefined}
      className={inputClass(invalid)}
      {...props}
    />
  );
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
    <div role={tone === "danger" ? "alert" : "status"} className={cx("rounded-lg border px-4 py-3 text-sm", tones[tone])}>
      {title && <div className="font-semibold">{title}</div>}
      <div className={title ? "mt-0.5" : undefined}>{children}</div>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-graphite-300 bg-white px-6 py-12 text-center">
      <h2 className="text-base font-semibold text-navy-900">{title}</h2>
      <p className="max-w-md text-sm text-graphite-700">{body}</p>
      {action}
    </div>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-graphite-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-graphite-900">{children}</dd>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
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
