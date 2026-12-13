"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { buttonClass } from "./ui";

/**
 * Submit button with immediate acknowledgement and double-submit protection
 * (Status spec §5: "Disable duplicate submission; show immediate acknowledgement").
 */
export function SubmitButton({
  children,
  pendingLabel = "Submitting…",
  variant = "primary",
  className,
  disabled,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} aria-disabled={pending || disabled} className={buttonClass(variant, className)}>
      {pending && (
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 animate-spin">
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
          <path d="M14 8a6 6 0 00-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )}
      <span aria-live="polite">{pending ? pendingLabel : children}</span>
    </button>
  );
}
