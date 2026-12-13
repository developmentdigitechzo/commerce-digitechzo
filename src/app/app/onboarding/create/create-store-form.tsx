"use client";

import { useActionState, useState } from "react";
import { createNativeStoreAction } from "@/server/actions/stores";
import { Alert, Field, Input, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

interface Country {
  code: string;
  name: string;
  currency: string;
  timezone: string;
}

export function CreateStoreForm({ countries, timezones }: { countries: Country[]; timezones: string[] }) {
  const [state, action] = useActionState(createNativeStoreAction, { ok: false });
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  const initialCountry = v.country || "IN";
  const preset = countries.find((c) => c.code === initialCountry);
  const [currency, setCurrency] = useState(v.currency || preset?.currency || "INR");
  const [timezone, setTimezone] = useState(v.timezone || preset?.timezone || "Asia/Kolkata");
  const currencies = Array.from(new Set(countries.map((c) => c.currency))).sort();

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Store name" name="name" error={fe.name} hint="Shown to customers. You can change it later.">
        <Input name="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={80} placeholder="e.g. Aurora Goods" />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Country / region" name="country" error={fe.country}>
          <Select
            name="country"
            defaultValue={initialCountry}
            invalid={!!fe.country}
            onChange={(e) => {
              const c = countries.find((x) => x.code === e.target.value);
              if (c) {
                setCurrency(c.currency);
                setTimezone(c.timezone);
              }
            }}
          >
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Currency" name="currency" error={fe.currency}>
          <Select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} invalid={!!fe.currency}>
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Time zone" name="timezone" error={fe.timezone} hint="Used for reports and scheduled automations.">
        <Select name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} invalid={!!fe.timezone}>
          {timezones.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex justify-end">
        <SubmitButton pendingLabel="Creating store…">Create draft store</SubmitButton>
      </div>
    </form>
  );
}
