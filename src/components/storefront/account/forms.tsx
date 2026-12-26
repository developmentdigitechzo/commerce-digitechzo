"use client";

/**
 * Client forms of the buyer account area. Each posts to a server action that resolves the store from the slug
 * and the buyer from the cookie. Inputs are 16px (no zoom on phones) and at least 48px tall; errors are tied to
 * their field and announced.
 */
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { addToCart } from "@/lib/cart-storage";
import { Icon, StatusGlyph } from "@/components/icons";
import { sfOutline, sfPrimary } from "../parts";
import { countryOptions } from "@/lib/locale-options";
import type { FormState } from "@/server/actions/result";
import { useKeptForm } from "@/components/use-kept-form";
import {
  buyerAddressChangeAction,
  buyerAddressSaveAction,
  buyerBuyAgainAction,
  buyerCancelRequestAction,
  buyerConsentAction,
  buyerDeletionAction,
  buyerForgotAction,
  buyerPasswordAction,
  buyerProfileAction,
  buyerResetAction,
  buyerReviewAction,
  buyerSignInAction,
  buyerSignOutAction,
  buyerSignUpAction,
  buyerVerifyAction,
} from "@/server/actions/buyer";

/**
 * useActionState plus what the browser must do after a successful action: go to the address the server names
 * (a full page load, so every part of the page sees the new sign-in state), or re-read the page's saved data.
 */
function useActionState(action: (prev: FormState, fd: FormData) => Promise<FormState>) {
  const router = useRouter();
  // Navigation starts as soon as the answer arrives: the page may re-render (and drop this form) right after
  // an action that changes the sign-in cookie, so it cannot wait for an effect.
  const run = useCallback(
    async (prev: FormState, fd: FormData) => {
      const next = await action(prev, fd);
      if (next.ok && next.data?.go) window.location.assign(next.data.go);
      return next;
    },
    [action],
  );
  const [state, form] = useKeptForm(run);
  useEffect(() => {
    if (state.ok && !state.data?.go) router.refresh();
  }, [state, router]);
  // The plain action for one-button forms; `form` for those people type or choose in.
  return [state, form.action, form] as const;
}
export const accInput =
  "min-h-13 w-full rounded-[min(var(--sf-radius),1rem)] border-2 border-sf-border bg-sf-bg px-4 text-base text-sf-text transition-colors duration-150 placeholder:text-sf-muted hover:border-[color-mix(in_oklab,var(--sf-primary)_40%,var(--sf-border))] focus:border-sf-primary aria-[invalid=true]:border-sf-text";
export const accButton = `${sfPrimary} !min-h-13 !text-base disabled:cursor-not-allowed disabled:opacity-50`;
export const accButtonOutline = `${sfOutline} !text-base disabled:cursor-not-allowed disabled:opacity-50`;
const linkClass = "inline-flex min-h-11 items-center font-medium text-sf-text underline";

function Submit({ children, pending: pendingLabel, variant = "primary", className }: { children: ReactNode; pending: string; variant?: "primary" | "outline"; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} aria-disabled={pending} className={`${variant === "primary" ? accButton : accButtonOutline} ${className ?? ""}`}>
      {pending && <StatusGlyph icon="spinner" />}
      {pending ? pendingLabel : children}
    </button>
  );
}

function Message({ state }: { state: FormState }) {
  if (!state.message) return null;
  return (
    <p role={state.ok ? "status" : "alert"} data-testid={state.ok ? "form-ok" : "form-error"} className="animate-rise-in rounded-sf bg-sf-surface px-4 py-3 text-sm text-sf-text ring-2 ring-sf-border">
      {!state.ok && <span aria-hidden="true">! </span>}
      {state.message}
    </p>
  );
}

function Field({ label, name, error, hint, children, ...rest }: { label: string; name: string; error?: string; hint?: string; children?: ReactNode } & Omit<ComponentProps<"input">, "name" | "children">) {
  const id = `${useId()}-${name}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-sf-text">{label}</label>
      {children ?? <input id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={accInput} {...rest} />}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-sf-muted">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-sm font-medium text-sf-text"><span aria-hidden="true">! </span>{error}</p>}
    </div>
  );
}

const Slug = ({ slug }: { slug: string }) => <input type="hidden" name="slug" value={slug} />;

/* -------------------------------------------------------------------- auth */

export function SignInForm({ slug, next, forgotHref }: { slug: string; next: string; forgotHref: string }) {
  const [state, action] = useActionState(buyerSignInAction);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="buyer-signin-form">
      <Slug slug={slug} />
      <input type="hidden" name="next" value={next} />
      <Message state={state} />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} defaultValue={state.values?.email} error={state.fieldErrors?.email} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required maxLength={200} error={state.fieldErrors?.password} />
      <Submit pending="Signing in…">Sign in</Submit>
      <Link href={forgotHref} className={linkClass}>Forgot password?</Link>
    </form>
  );
}

export function SignUpForm({ slug, storeName }: { slug: string; storeName: string }) {
  const [state, , form] = useActionState(buyerSignUpAction);
  if (state.ok) {
    return (
      <div className="flex flex-col gap-4" data-testid="buyer-signup-done">
        <Message state={state} />
        {state.data?.testLink && (
          <p className="rounded-sf border border-dashed border-sf-border px-4 py-3 text-sm text-sf-text" data-testid="buyer-test-link">
            <strong>Test mode.</strong> This store&apos;s email is not connected, so nothing was really sent. Use this link instead:{" "}
            <a href={state.data.testLink} className="break-all font-medium underline">{state.data.testLink}</a>
          </p>
        )}
      </div>
    );
  }
  return (
    <form {...form} className="flex flex-col gap-4" data-testid="buyer-signup-form">
      <Slug slug={slug} />
      <Message state={state} />
      <Field label="Full name" name="name" autoComplete="name" required maxLength={100} defaultValue={state.values?.name} error={state.fieldErrors?.name} />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} defaultValue={state.values?.email} error={state.fieldErrors?.email} hint="We send a link to this address to confirm it is yours." />
      <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} defaultValue={state.values?.phone} error={state.fieldErrors?.phone} />
      <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} error={state.fieldErrors?.password} hint="At least 10 characters." />
      <Submit pending="Creating your account…">Create account</Submit>
      <p className="text-xs text-sf-muted">This account is only for {storeName}.</p>
    </form>
  );
}

export function ForgotForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(buyerForgotAction);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="buyer-forgot-form">
      <Slug slug={slug} />
      <Message state={state} />
      <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} defaultValue={state.values?.email} error={state.fieldErrors?.email} />
      <Submit pending="Sending…">Send reset link</Submit>
    </form>
  );
}

export function ResetForm({ slug, token }: { slug: string; token: string }) {
  const [state, action] = useActionState(buyerResetAction);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="buyer-reset-form">
      <Slug slug={slug} />
      <input type="hidden" name="token" value={token} />
      <Message state={state} />
      <Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} error={state.fieldErrors?.password} hint="At least 10 characters." />
      <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required maxLength={200} error={state.fieldErrors?.confirm} />
      <Submit pending="Saving…">Save new password</Submit>
    </form>
  );
}

export function VerifyForm({ slug, token }: { slug: string; token: string }) {
  const [state, action] = useActionState(buyerVerifyAction);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="buyer-verify-form">
      <Slug slug={slug} />
      <input type="hidden" name="token" value={token} />
      <Message state={state} />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required maxLength={200} hint="The password you chose when you signed up. This proves the account is yours." />
      <Submit pending="Confirming…">Confirm email and sign in</Submit>
    </form>
  );
}

export function SignOutButton({ slug }: { slug: string }) {
  const [state, action] = useActionState(buyerSignOutAction);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Slug slug={slug} />
      {!state.ok && state.message && <p role="alert" className="text-sm font-medium text-sf-text">You are still signed in. Check your connection and try again.</p>}
      <Submit pending="Signing out…" variant="outline">Sign out</Submit>
    </form>
  );
}

/* ----------------------------------------------------------------- profile */

export function ProfileForm({ slug, name, phone, email }: { slug: string; name: string; phone: string; email: string }) {
  const [state, , form] = useActionState(buyerProfileAction);
  return (
    <form {...form} className="flex flex-col gap-4" data-testid="buyer-profile-form">
      <Slug slug={slug} />
      <Message state={state} />
      <Field label="Full name" name="name" autoComplete="name" required maxLength={100} defaultValue={state.values?.name ?? name} error={state.fieldErrors?.name} />
      <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} defaultValue={state.values?.phone ?? phone} error={state.fieldErrors?.phone} />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-sf-text">Email</span>
        <span className="break-all text-base text-sf-text" data-testid="buyer-email">{email}</span>
        <span className="text-xs text-sf-muted">Confirmed. The email address of an account cannot be changed yet.</span>
      </div>
      <Submit pending="Saving…">Save details</Submit>
    </form>
  );
}

export function PasswordForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(buyerPasswordAction);
  return (
    <form action={action} key={state.ok ? "done" : "edit"} className="flex flex-col gap-4" data-testid="buyer-password-form">
      <Slug slug={slug} />
      <Message state={state} />
      <Field label="Current password" name="current" type="password" autoComplete="current-password" required maxLength={200} error={state.fieldErrors?.current} />
      <Field label="New password" name="next" type="password" autoComplete="new-password" required minLength={10} maxLength={200} error={state.fieldErrors?.next} hint="At least 10 characters. Other devices are signed out." />
      <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required maxLength={200} error={state.fieldErrors?.confirm} />
      <Submit pending="Saving…" variant="outline">Change password</Submit>
    </form>
  );
}

export function ConsentForm({ slug, on, storeName }: { slug: string; on: boolean; storeName: string }) {
  const [state, , form] = useActionState(buyerConsentAction);
  const current = state.ok ? state.values?.marketing === "on" : on;
  return (
    <form {...form} key={String(current)} className="flex flex-col gap-4" data-testid="buyer-consent-form">
      <Slug slug={slug} />
      <Message state={state} />
      <label className="flex min-h-12 items-start gap-3 text-base text-sf-text">
        <input type="checkbox" name="marketing" defaultChecked={current} className="mt-1 h-6 w-6 shrink-0" />
        <span>
          Email me news and offers from {storeName}.
          <span className="block text-sm text-sf-muted">Optional. Order updates are not affected by this choice.</span>
        </span>
      </label>
      <Submit pending="Saving…" variant="outline">Save email preference</Submit>
    </form>
  );
}

export function DeletionForm({ slug, requested }: { slug: string; requested: boolean }) {
  const [state, action] = useActionState(buyerDeletionAction);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="buyer-deletion-form">
      <Slug slug={slug} />
      <input type="hidden" name="intent" value={requested ? "withdraw" : "request"} />
      <Message state={state} />
      {requested ? (
        <Submit pending="Saving…" variant="outline">Withdraw my deletion request</Submit>
      ) : (
        <>
          <Field label="Type DELETE to confirm" name="confirm" autoComplete="off" autoCapitalize="characters" maxLength={10} error={state.fieldErrors?.confirm} />
          <Submit pending="Sending…" variant="outline">Ask the store to delete my account</Submit>
        </>
      )}
    </form>
  );
}

/* --------------------------------------------------------------- addresses */

export interface AddressValues {
  id?: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

export function AddressForm({ slug, address, cancelHref }: { slug: string; address: AddressValues; cancelHref: string }) {
  const [state, , form] = useActionState(buyerAddressSaveAction);
  const v = (k: keyof AddressValues) => state.values?.[k] ?? String(address[k] ?? "");
  const e = state.fieldErrors ?? {};
  const countryId = useId();
  return (
    <form {...form} className="grid gap-4 sm:grid-cols-2" data-testid="buyer-address-form">
      <Slug slug={slug} />
      {address.id && <input type="hidden" name="addressId" value={address.id} />}
      <div className="sm:col-span-2"><Message state={state} /></div>
      <Field label="Recipient name" name="recipientName" autoComplete="name" required maxLength={100} defaultValue={v("recipientName")} error={e.recipientName} />
      <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} defaultValue={v("phone")} error={e.phone} />
      <div className="sm:col-span-2"><Field label="Address line 1" name="line1" autoComplete="address-line1" required maxLength={200} defaultValue={v("line1")} error={e.line1} /></div>
      <div className="sm:col-span-2"><Field label="Address line 2 (optional)" name="line2" autoComplete="address-line2" maxLength={200} defaultValue={v("line2")} error={e.line2} /></div>
      <Field label="City" name="city" autoComplete="address-level2" required maxLength={100} defaultValue={v("city")} error={e.city} />
      <Field label="State / region (optional)" name="state" autoComplete="address-level1" maxLength={100} defaultValue={v("state")} error={e.state} />
      <Field label="Postal code" name="postalCode" autoComplete="postal-code" required maxLength={20} defaultValue={v("postalCode")} error={e.postalCode} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={countryId} className="text-sm font-medium text-sf-text">Country</label>
        <select id={countryId} name="country" defaultValue={v("country")} autoComplete="country" className={accInput}>
          {countryOptions.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
        {e.country && <p role="alert" className="text-sm font-medium text-sf-text">! {e.country}</p>}
      </div>
      <label className="flex min-h-12 items-center gap-3 text-base text-sf-text sm:col-span-2">
        <input type="checkbox" name="isDefault" defaultChecked={address.isDefault} className="h-6 w-6 shrink-0" />
        Use as my default address
      </label>
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <Submit pending="Saving…">{address.id ? "Save address" : "Add address"}</Submit>
        <Link href={cancelHref} className={accButtonOutline}>Cancel</Link>
      </div>
    </form>
  );
}

export function AddressRowActions({ slug, addressId, isDefault, editHref }: { slug: string; addressId: string; isDefault: boolean; editHref: string }) {
  const [state, action] = useActionState(buyerAddressChangeAction);
  return (
    <div className="flex flex-col gap-2">
      {state.message && !state.ok && <Message state={state} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Link href={editHref} className={linkClass}>Edit</Link>
        {!isDefault && (
          <form action={action}>
            <Slug slug={slug} />
            <input type="hidden" name="addressId" value={addressId} />
            <input type="hidden" name="intent" value="default" />
            <button type="submit" className={linkClass}>Make default</button>
          </form>
        )}
        <form action={action}>
          <Slug slug={slug} />
          <input type="hidden" name="addressId" value={addressId} />
          <input type="hidden" name="intent" value="delete" />
          <button type="submit" className={linkClass} aria-label="Remove this address">Remove</button>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ orders */

export function CancelRequestForm({ slug, orderNumber }: { slug: string; orderNumber: number }) {
  const [state, , form] = useActionState(buyerCancelRequestAction);
  if (state.ok) return <Message state={state} />;
  return (
    <details className="rounded-sf border border-sf-border p-4" data-testid="cancel-request">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-base font-medium text-sf-text">Ask the store to cancel this order</summary>
      <form {...form} className="mt-3 flex flex-col gap-4">
        <Slug slug={slug} />
        <input type="hidden" name="orderNumber" value={orderNumber} />
        <Message state={state} />
        <Field label="Reason (optional)" name="reason" maxLength={300} />
        <p className="text-sm text-sf-muted">This sends a request. The order stays active until the store cancels it.</p>
        <Submit pending="Sending…" variant="outline">Send cancellation request</Submit>
      </form>
    </details>
  );
}

export function BuyAgainButton({ slug, orderNumber, cartHref }: { slug: string; orderNumber: number; cartHref: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function run() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await buyerBuyAgainAction({ slug, orderNumber });
      if (!res.ok) setNote(res.message);
      else if (res.data.lines.length === 0) setNote("None of these items can be bought right now.");
      else {
        let added = 0;
        for (const l of res.data.lines) if (addToCart(slug, l.variantId, l.quantity).ok) added += 1;
        if (res.data.skipped > 0 || added < res.data.lines.length) setNote(`${added} of ${res.data.lines.length + res.data.skipped} items were added. The rest cannot be bought right now. Prices in your cart are today's prices.`);
        else {
          router.push(cartHref);
          return;
        }
      }
    } catch {
      setNote("We could not reach the store. Check your connection and try again.");
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={run} disabled={busy} className={accButtonOutline} data-testid="buy-again">
        {busy ? "Adding…" : "Buy again"}
      </button>
      <div aria-live="polite" className="text-sm text-sf-text">
        {note && (
          <p data-testid="buy-again-note">
            {note} <Link href={cartHref} className="font-medium underline">View cart</Link>
          </p>
        )}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- reviews */

export function ReviewForm({ slug, productSlug, existing }: { slug: string; productSlug: string; existing: { rating: number; body: string } | null }) {
  const [state, , form] = useActionState(buyerReviewAction);
  const rating = state.values?.rating ?? (existing ? String(existing.rating) : "");
  const bodyId = useId();
  return (
    <form {...form} className="flex flex-col gap-4" data-testid="review-form">
      <Slug slug={slug} />
      <input type="hidden" name="productSlug" value={productSlug} />
      <Message state={state} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-sf-text">Your rating</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1 rounded-full border-2 border-sf-border bg-sf-bg px-3 text-base font-semibold text-sf-text transition-transform duration-200 ease-spring active:scale-90 has-[:checked]:border-sf-primary has-[:checked]:bg-sf-primary has-[:checked]:text-sf-on-primary has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
              <input type="radio" name="rating" value={n} defaultChecked={rating === String(n)} required className="sr-only" />
              {n}
              <span className="sr-only">{n === 1 ? "star" : "stars"} out of 5</span>
              <span aria-hidden="true">★</span>
            </label>
          ))}
        </div>
        {state.fieldErrors?.rating && <p role="alert" className="mt-1 text-sm font-medium text-sf-text">! {state.fieldErrors.rating}</p>}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={bodyId} className="text-sm font-medium text-sf-text">Your review (optional)</label>
        <textarea id={bodyId} name="body" rows={4} maxLength={2000} defaultValue={state.values?.body ?? existing?.body ?? ""} className={`${accInput} py-3`} />
        {state.fieldErrors?.body && <p role="alert" className="text-sm font-medium text-sf-text">! {state.fieldErrors.body}</p>}
      </div>
      <Submit pending="Sending…" variant="outline">{existing ? "Update my review" : "Send review"}</Submit>
    </form>
  );
}
