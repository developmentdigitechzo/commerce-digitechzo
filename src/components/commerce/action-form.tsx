"use client";

/**
 * Small form kit for server-rendered merchant pages: <ActionForm> runs a server action and shares its
 * result through context, so server components can compose fields that show their own error and keep
 * what the user typed after a failed save.
 */
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import type { FormState } from "@/server/actions/result";
import { useKeptForm } from "@/components/use-kept-form";
import { Alert, Field, Input, Select, inputClass } from "@/components/ui";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
const Ctx = createContext<FormState>({ ok: false });

/** Result of the surrounding ActionForm, for fields and bars that draw their own error. */
export const useActionResult = () => useContext(Ctx);

export function ActionForm({
  action,
  children,
  className,
  testId,
  withKey = false,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  testId?: string;
  /** Adds a hidden idempotencyKey that stays the same across retries and changes after a success. */
  withKey?: boolean;
}) {
  // Emptied after a success only: an "add another" form starts blank, an edit form shows the saved values.
  const [state, form] = useKeptForm(action, { resetOnSuccess: true });
  // Once a refused field is being corrected, its summary line no longer describes what is on screen.
  const [correcting, setCorrecting] = useState<FormState | null>(null);
  const [key, setKey] = useState("");
  useEffect(() => {
    // A new key per completed submission: a double click repeats the key, a later submission does not.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- generated on the client only, so server and first client render match
    if (withKey && (key === "" || state.ok)) setKey(`m_${crypto.randomUUID()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <Ctx.Provider value={state}>
      <form {...form} onInput={(e) => (e.target as Element).matches('[aria-invalid="true"]') && setCorrecting(state)} noValidate className={className ?? "flex flex-col gap-4"} data-testid={testId}>
        {withKey && <input type="hidden" name="idempotencyKey" value={key} />}
        {state.message && correcting !== state && (
          <div data-form-message data-testid={testId ? `${testId}-message` : undefined}>
            <Alert tone={state.ok ? "success" : "danger"}>{state.message}</Alert>
          </div>
        )}
        {children}
      </form>
    </Ctx.Provider>
  );
}

function useField(name: string, errorKey: string | undefined, defaultValue: string | undefined, keep: boolean) {
  const state = useContext(Ctx);
  const error = state.fieldErrors?.[errorKey ?? name];
  // After a failed save the typed text is shown again; after a success the saved value (or blank) is.
  const value = keep && !state.ok && state.values && name in state.values ? state.values[name]! : (defaultValue ?? "");
  return { error, value, stamp: state };
}

export function AField({
  label,
  name,
  errorKey,
  hint,
  defaultValue,
  keep = true,
  id,
  ...rest
}: { label: string; name: string; errorKey?: string; hint?: ReactNode; defaultValue?: string; keep?: boolean } & Omit<React.ComponentProps<"input">, "name" | "defaultValue">) {
  const { error, value } = useField(name, errorKey, defaultValue, keep);
  // Several forms on one page reuse field names, so ids are generated instead of derived from the name.
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} name={fid} error={error} hint={hint}>
      <Input name={name} defaultValue={value} key={value} invalid={!!error} {...rest} id={fid} />
    </Field>
  );
}

export function ATextarea({
  label,
  name,
  errorKey,
  hint,
  defaultValue,
  rows = 3,
  maxLength,
}: {
  label: string;
  name: string;
  errorKey?: string;
  hint?: ReactNode;
  defaultValue?: string;
  rows?: number;
  maxLength?: number;
}) {
  const { error, value } = useField(name, errorKey, defaultValue, true);
  const fid = useId();
  return (
    <Field label={label} name={fid} error={error} hint={hint}>
      <textarea id={fid} name={name} rows={rows} maxLength={maxLength} defaultValue={value} key={value} aria-invalid={error ? true : undefined} className={`${inputClass(!!error)} py-2`} />
    </Field>
  );
}

export function ASelect({
  label,
  name,
  errorKey,
  hint,
  defaultValue,
  children,
  id,
  ...rest
}: { label: string; name: string; errorKey?: string; hint?: ReactNode; defaultValue?: string; children: ReactNode } & Omit<React.ComponentProps<"select">, "name" | "defaultValue">) {
  const { error, value } = useField(name, errorKey, defaultValue, true);
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} name={fid} error={error} hint={hint}>
      <Select name={name} defaultValue={value} key={value} invalid={!!error} {...rest} id={fid}>
        {children}
      </Select>
    </Field>
  );
}

/** Error text for a field that is not a single input (a group of checkboxes, a list). */
export function AError({ errorKey }: { errorKey: string }) {
  const state = useContext(Ctx);
  const error = state.fieldErrors?.[errorKey];
  return error ? (
    <p className="text-xs font-medium text-danger-700" role="alert">
      {error}
    </p>
  ) : null;
}

export function ACheck({ name, label, hint, defaultChecked, testId }: { name: string; label: string; hint?: ReactNode; defaultChecked?: boolean; testId?: string }) {
  return (
    <label className="flex min-h-11 items-start gap-3 text-sm text-graphite-900">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 h-5 w-5 shrink-0" data-testid={testId} />
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-graphite-500">{hint}</span>}
      </span>
    </label>
  );
}
