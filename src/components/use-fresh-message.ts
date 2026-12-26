"use client";

import { useState } from "react";
import type { FormState } from "@/server/actions/result";

/**
 * A success message is about the record as it was then. When another form changes the same record (`stamp`, its
 * last-changed time, moves on) the older message goes, so two forms on one page never both claim to be the latest.
 */
export function useFreshMessage(state: FormState, stamp: string): string | undefined {
  const [seen, setSeen] = useState({ state, stamp });
  if (seen.state !== state) setSeen({ state, stamp });
  const current = seen.state === state ? seen.stamp : stamp;
  return state.ok && current !== stamp ? undefined : state.message;
}
