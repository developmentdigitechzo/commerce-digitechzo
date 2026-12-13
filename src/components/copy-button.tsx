"use client";

import { useState } from "react";
import { Button } from "./ui";
import { Icon } from "./icons";

/** Copies text to the clipboard and confirms (or reports failure) in an announced status. */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  }
  return (
    <>
      <Button type="button" variant="secondary" size="sm" className={className} onClick={copy}>
        <Icon name={state === "copied" ? "check" : "copy"} size="sm" />
        {label}
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </>
  );
}
