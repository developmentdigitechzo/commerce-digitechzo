import type { ComponentProps, ReactNode } from "react";

export const sfInput =
  "min-h-11 w-full rounded-sf border border-sf-border bg-sf-bg px-3 text-sm text-sf-text placeholder:text-sf-muted aria-[invalid=true]:border-sf-text";

/** Labelled text control for the public storefront (theme classes, error + hint wired with aria). */
export function SfField({
  label,
  name,
  error,
  hint,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium text-sf-text">{label}</label>
      {children}
      {hint && !error && <p id={`${name}-hint`} className="text-xs text-sf-muted">{hint}</p>}
      {error && <p id={`${name}-error`} className="text-xs font-medium text-sf-text" role="alert"><span aria-hidden="true">! </span>{error}</p>}
    </div>
  );
}

export function SfInput({ name, error, hint, ...rest }: ComponentProps<"input"> & { name: string; error?: string; hint?: string }) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;
  return <input id={name} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={sfInput} {...rest} />;
}
