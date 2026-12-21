import type { StatusMeta } from "@/lib/status";

/** Status vocabulary of Product Studio jobs. Every value is a persisted state. */
export const studioJobStatusMeta = {
  queued: { label: "Queued", tone: "info", icon: "clock", hint: "Accepted, waiting to start." },
  in_progress: { label: "In progress", tone: "progress", icon: "spinner", hint: "Images are being made." },
  completed: { label: "Completed", tone: "success", icon: "check", hint: "All images are ready." },
  partially_completed: { label: "Partially completed", tone: "warning", icon: "alert", hint: "Some images are ready; some could not be made." },
  failed: { label: "Failed", tone: "danger", icon: "x", hint: "No image could be made. You can try again." },
  needs_attention: { label: "Needs attention", tone: "warning", icon: "alert", hint: "Something must be fixed before this can continue." },
} as const satisfies Record<string, StatusMeta>;

export const addOnStateMeta = {
  available: { label: "Available", tone: "success", icon: "check", hint: "Built and ready to use." },
  needs_ai_key: { label: "Needs AI key", tone: "warning", icon: "alert", hint: "Built, but it needs an AI key that supports it." },
  planned: { label: "Planned", tone: "neutral", icon: "circle", hint: "Not built yet. It cannot be switched on." },
} as const satisfies Record<string, StatusMeta>;
