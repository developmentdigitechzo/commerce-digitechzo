"use client";

import { useActionState } from "react";
import { platformConfirmEnrolmentAction, platformFinishEnrolmentAction, type EnrolFormState } from "@/server/actions/platform";
import { Alert, Disclosure, Field, Input } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

const STEP =
  "relative pl-12 [counter-increment:step] before:absolute before:left-0 before:top-0 before:flex before:h-9 before:w-9 before:items-center before:justify-center before:rounded-full before:bg-navy-900 before:text-base before:font-bold before:text-white before:content-[counter(step)]";
const groups = (s: string) => s.match(/.{1,4}/g)?.join(" ") ?? s;

/**
 * Step A: add the key to an authenticator app and confirm one code. Step B: the 10 recovery codes, shown once,
 * then "continue" creates the session. `view` is null when the code was already confirmed (codes were shown).
 */
export function EnrolForm({ view }: { view: { secret: string; otpauthUri: string; email: string } | null }) {
  const [state, confirm] = useActionState<EnrolFormState, FormData>(platformConfirmEnrolmentAction, { ok: false });
  if (state.ok && state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} />;
  if (!view) return <RecoveryCodes codes={null} />;
  return (
    <div className="flex flex-col gap-5 text-sm text-graphite-700">
      <p>
        Staff accounts need a second step at every sign-in: a 6-digit code from an authenticator app on your phone. Any app that supports
        time-based codes works.
      </p>
      <ol className="flex list-none flex-col gap-8 [counter-reset:step]">
        <li className={STEP}>
          <p className="text-base font-bold text-graphite-900">Add this account to your authenticator app</p>
          <p className="mt-1">On this phone, tap the button. Otherwise choose &quot;enter a setup key&quot; in the app and type the key below.</p>
          <a
            href={view.otpauthUri}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-graphite-300 bg-white px-5 text-sm font-semibold text-graphite-900 transition-transform duration-200 ease-spring hover:bg-graphite-50 active:scale-95"
          >
            Open in authenticator app
          </a>
          <dl className="mt-3 grid gap-2 rounded-2xl bg-hue-soft p-4">
            <div>
              <dt className="text-xs text-graphite-700">Account</dt>
              <dd className="break-all text-graphite-900">{view.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-graphite-700">Setup key (time-based)</dt>
              <dd className="select-all break-all font-mono text-base tracking-wide text-graphite-900" data-testid="totp-secret">
                {groups(view.secret)}
              </dd>
            </div>
          </dl>
          <Disclosure summary="Show the full setup link" className="mt-2">
            <p className="select-all break-all font-mono text-xs text-graphite-700">{view.otpauthUri}</p>
          </Disclosure>
          <p className="mt-2 text-xs text-graphite-700">Keep this key private. It is not shown again after set-up.</p>
        </li>
        <li className={STEP}>
          <p className="text-base font-bold text-graphite-900">Type the 6-digit code the app shows</p>
          <form action={confirm} className="mt-3 flex flex-col gap-4" noValidate>
            {state.message && !state.ok && <Alert>{state.message}</Alert>}
            <Field label="6-digit code" name="code">
              <Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required />
            </Field>
            <SubmitButton pendingLabel="Checking…" className="w-full sm:w-auto">
              Turn on two-step sign-in
            </SubmitButton>
          </form>
        </li>
      </ol>
    </div>
  );
}

function RecoveryCodes({ codes }: { codes: string[] | null }) {
  const [state, finish] = useActionState(platformFinishEnrolmentAction, { ok: false });
  return (
    <div className="flex flex-col gap-4 text-sm text-graphite-700">
      <Alert tone="success" title="Two-step sign-in is on">
        From now on you need your password and a code from your app.
      </Alert>
      {codes ? (
        <>
          <div>
            <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">Save your recovery codes now</h2>
            <p className="mt-1">
              If you lose your phone, each code below lets you sign in once. They are shown only this time and we keep only a scrambled copy,
              so we cannot show them again. Store them in a password manager.
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2 rounded-2xl bg-hue-soft p-4 font-mono text-base text-graphite-900 sm:grid-cols-2" data-testid="recovery-codes">
            {codes.map((c) => (
              <li key={c} className="select-all">
                {c}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Your recovery codes were shown once on the previous screen. If you did not save them, ask the platform owner to reset your two-step sign-in.</p>
      )}
      <form action={finish} className="flex flex-col gap-4" noValidate>
        {state.message && !state.ok && <Alert>{state.message}</Alert>}
        <label className="flex min-h-11 items-center gap-3 text-sm text-graphite-900">
          <input type="checkbox" name="saved" value="yes" className="size-6 shrink-0 accent-navy-900" required />
          I have saved my recovery codes somewhere safe
        </label>
        <SubmitButton pendingLabel="Signing in…" className="w-full sm:w-auto">
          Continue to the portal
        </SubmitButton>
      </form>
    </div>
  );
}
