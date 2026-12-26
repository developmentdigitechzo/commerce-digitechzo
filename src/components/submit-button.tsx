"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { buttonClass } from "./ui";
import { StatusGlyph } from "./icons";

/**
 * Submit button with immediate acknowledgement and double-submit protection
 * (Status spec §5: "Disable duplicate submission; show immediate acknowledgement").
 */
export function SubmitButton({
  children,
  pendingLabel = "Submitting…",
  variant = "primary",
  size = "md",
  className,
  disabled,
  name,
  value,
}: {
  children: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  size?: "md" | "sm";
  className?: string;
  disabled?: boolean;
  /** Sent with the form when this button submits it (a form with two outcomes). */
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending || disabled} aria-disabled={pending || disabled} className={buttonClass(variant, className, size)}>
      {pending && <StatusGlyph icon="spinner" size="md" />}
      <span aria-live="polite">{pending ? pendingLabel : children}</span>
    </button>
  );
}
