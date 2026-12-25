"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { unstable_rethrow } from "next/navigation";
import type { FormState } from "@/server/actions/result";
import { focusFirstError } from "@/components/focus-first-error";

const LOST = "We could not reach the server, so this may not be saved. Check your connection and try again. What you typed is still here.";

/**
 * useActionState for forms people type into. React empties a form after every action, also after a refused or
 * unsent one, which silently undoes ticks, choices and typed text. Here the form is sent from onSubmit, so
 * nothing is emptied; a lost connection becomes a message instead of replacing the page; and after a refusal the
 * first wrong field (or else the message: data-form-message, or any alert in the form) comes into view.
 * Usage: `const [state, form, saves] = useKeptForm(action); <form {...form}>`. `saves` goes up with every success:
 * use it as a key on what must start afresh after a save. Prefer that to resetOnSuccess when the form holds
 * controlled fields or a multiple select, which a browser reset puts back to their first values.
 */
export function useKeptForm<S extends FormState>(
  action: (prev: S, fd: FormData) => Promise<S>,
  { lost = LOST, resetOnSuccess = false }: { lost?: string; resetOnSuccess?: boolean } = {},
) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, run] = useActionState<S, FormData>(async (prev, fd) => {
    try {
      return await action(prev as S, fd);
    } catch (e) {
      unstable_rethrow(e); // a redirect after success is not a failure
      const values = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
      return { ...(prev as S), ok: false, message: lost, fieldErrors: undefined, values };
    }
  }, { ok: false } as Awaited<S>);
  const [seen, setSeen] = useState(state);
  const [saves, setSaves] = useState(0);
  if (state !== seen) {
    setSeen(state);
    if (state.ok) setSaves(saves + 1);
  }
  useEffect(() => {
    if (state.ok) {
      if (resetOnSuccess) ref.current?.reset();
    } else if (state.message && !focusFirstError(ref.current)) {
      (ref.current?.querySelector("[data-form-message]") ?? ref.current?.querySelector('[role="alert"]'))?.scrollIntoView({ block: "center" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [state]);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => run(fd));
  };
  return [state, { ref, action: run, onSubmit }, saves] as const;
}
