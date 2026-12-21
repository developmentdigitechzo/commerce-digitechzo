"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { buttonClass, cx } from "./ui";
import { Icon, type IconName } from "./icons";

/**
 * Accessible confirmation dialog on the native <dialog> element (G-06): modal, focus trapped by the browser,
 * Escape closes, focus returns to the trigger. The safe action (Cancel) is first and focused; the confirm
 * action is passed as `children` (usually a <form action={...}> with a SubmitButton) so the server action,
 * its idempotency and its error handling stay with the caller. Bottom sheet on phones, centred from sm.
 */
export function ConfirmDialog({
  triggerLabel,
  triggerVariant = "danger",
  triggerIcon,
  title,
  description,
  tone = "danger",
  cancelLabel = "Cancel",
  children,
}: {
  triggerLabel: string;
  triggerVariant?: "primary" | "secondary" | "ghost" | "danger";
  triggerIcon?: IconName;
  title: string;
  /** One sentence naming the consequence (what changes, whether it can be undone). */
  description: ReactNode;
  tone?: "danger" | "neutral";
  cancelLabel?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={buttonClass(triggerVariant)}>
        {triggerIcon && <Icon name={triggerIcon} size="sm" />}
        {triggerLabel}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // Click on the backdrop (the dialog element itself, outside the panel) cancels.
          if (e.target === e.currentTarget) setOpen(false);
        }}
        className={cx(
          "m-0 mt-auto w-full max-w-none rounded-t-[var(--radius-dialog)] bg-white p-0 text-graphite-900 shadow-e4 open:animate-rise-in",
          "sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-md sm:rounded-[var(--radius-dialog)]",
        )}
      >
        <div className="px-6 pb-2 pt-6">
          {tone === "danger" && (
            <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-full bg-danger-50 text-danger-700">
              <Icon name="warning" />
            </span>
          )}
          <h2 id={titleId} className="text-title text-navy-900">
            {title}
          </h2>
          <div id={descId} className="mt-1.5 text-sm leading-6 text-graphite-600">
            {description}
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 px-6 pb-6 pt-4 sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          {/* autoFocus: the safe action receives focus when the dialog opens. */}
          <button type="button" autoFocus onClick={() => setOpen(false)} className={buttonClass("secondary")}>
            {cancelLabel}
          </button>
          {children}
        </div>
      </dialog>
    </>
  );
}
