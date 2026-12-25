"use client";

import { useState } from "react";
import { createNativeStoreAction } from "@/server/actions/stores";
import { Alert, Card, Field, Input, Select, StickyActions } from "@/components/ui";
import { ShopSign } from "@/components/living/sign";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";

interface Country {
  code: string;
  name: string;
  currency: string;
  timezone: string;
}

export function CreateStoreForm({ countries, timezones }: { countries: Country[]; timezones: string[] }) {
  const [state, form] = useKeptForm(createNativeStoreAction);
  const v = state.values ?? {};
  const fe = state.fieldErrors ?? {};
  const initialCountry = v.country || "IN";
  const preset = countries.find((c) => c.code === initialCountry);
  const [currency, setCurrency] = useState(v.currency || preset?.currency || "INR");
  const [timezone, setTimezone] = useState(v.timezone || preset?.timezone || "Asia/Kolkata");
  const [name, setName] = useState(v.name ?? "");
  const [country, setCountry] = useState(initialCountry);
  const currencies = Array.from(new Set(countries.map((c) => c.currency))).sort();

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
    <ShopSign name={name} place={countries.find((c) => c.code === country)?.name} currency={currency} className="lg:order-last lg:sticky lg:top-24" />
    <Card className="p-5 sm:p-6">
    <form {...form} className="flex flex-col gap-5" noValidate>
      {state.message && !state.ok && <Alert>{state.message}</Alert>}
      <Field label="Store name" name="name" error={fe.name} hint="Shown to customers.">
        <Input name="name" defaultValue={v.name} invalid={!!fe.name} required maxLength={80} placeholder="Store name" onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label="Country / region" name="country" error={fe.country}>
          <Select
            name="country"
            defaultValue={initialCountry}
            invalid={!!fe.country}
            onChange={(e) => {
              const c = countries.find((x) => x.code === e.target.value);
              setCountry(e.target.value);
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
      <Field label="Time zone" name="timezone" error={fe.timezone} hint="Used for reports and schedules.">
        <Select name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} invalid={!!fe.timezone}>
          {timezones.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </Field>
      <StickyActions>
        <SubmitButton pendingLabel="Creating store…">Create draft store</SubmitButton>
      </StickyActions>
    </form>
    </Card>
    </div>
  );
}
