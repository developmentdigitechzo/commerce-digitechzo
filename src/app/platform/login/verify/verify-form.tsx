"use client";

import Link from "@/components/link";
import { useActionState, useState } from "react";
import { platformVerifyAction } from "@/server/actions/platform";
import { Alert, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function VerifyForm() {
  const [state, action] = useActionState(platformVerifyAction, { ok: false });
  const [mode, setMode] = useState<"app" | "recovery">("app");
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      {mode === "app" ? (
        <Field label="6-digit code" name="code" hint="Open your authenticator app and type the code shown for DigiTechzo Commerce Staff.">
          <Input
            key="app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            autoFocus
            required
          />
        </Field>
      ) : (
        <Field label="Recovery code" name="code" hint="One of the 10 codes you saved when you set up two-step sign-in, like ABCD-EFGH-JKLM-NPQR. Each works once.">
          <Input key="recovery" name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} autoFocus required />
        </Field>
      )}
      <SubmitButton pendingLabel="Checking…" className="mt-2 w-full">
        Continue
      </SubmitButton>
      <button
        type="button"
        onClick={() => setMode(mode === "app" ? "recovery" : "app")}
        className="inline-flex min-h-11 items-center justify-center rounded-full px-2 text-sm font-medium text-accent-700 underline hover:bg-graphite-100"
      >
        {mode === "app" ? "Lost your phone? Use a recovery code" : "Use the code from my app instead"}
      </button>
      <Link href="/platform/login" className="inline-flex min-h-11 items-center justify-center text-sm text-graphite-700 underline">
        Start again with a different account
      </Link>
    </form>
  );
}
