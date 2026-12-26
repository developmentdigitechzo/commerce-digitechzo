"use client";

import { useActionState, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { useKeptForm } from "@/components/use-kept-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Card, Field, Input, KeyValue, Select } from "@/components/ui";
import { Helper } from "@/components/living/helper";
import { HuePanel } from "@/components/living/pieces";
import { AI_PROVIDER_LABELS, AI_PROVIDER_TYPES, AI_TEST_MESSAGES, type AiProviderType, type AiSettingsView } from "@/lib/ai-provider-options";
import { deleteAiSettingsAction, saveAiSettingsAction, testAiConnectionAction, type TestState } from "@/server/actions/ai-settings";
import type { FormState } from "@/server/actions/result";

const initial: FormState = { ok: false };
const MODEL_HINT: Record<AiProviderType, string> = {
  openai_compatible: "The model id exactly as your provider lists it.",
  anthropic: "The Claude model id exactly as Anthropic lists it.",
  gemini: "The Gemini model id exactly as Google lists it.",
};

export function AiSettingsForm({ settings }: { settings: AiSettingsView }) {
  const [save, saveForm, saves] = useKeptForm(saveAiSettingsAction);
  const [test, testAction] = useActionState<TestState, FormData>(testAiConnectionAction, initial);
  const [del, delAction] = useActionState(deleteAiSettingsAction, initial);
  const [type, setType] = useState<AiProviderType>((save.values?.providerType as AiProviderType) || settings.providerType || "openai_compatible");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const v = save.values;
  const sameProvider = settings.configured && settings.providerType === type;

  return (
    <div className="flex flex-col gap-4">
      <HuePanel hue="teal" className="sm:p-6">
        <div className="flex items-center gap-4 sm:gap-6">
          <Helper mood={test.message ? (test.ok ? "happy" : "sorry") : "idle"} className="w-24 sm:w-32" />
          <dl className="min-w-0 flex-1">
            <dt className="text-[0.8125rem] font-semibold text-hue-ink">The assistant is answered by</dt>
            <dd className="mt-0.5 break-words text-xl font-bold leading-7 tracking-[-0.025em] text-navy-900" data-testid="ai-engine">{settings.engine.label}</dd>
          </dl>
        </div>
        {!settings.configured && (
          <p className="mt-3 text-sm leading-6 text-graphite-700">It works out of the box. If you want it to understand free-form Tamil, Tanglish and English better, connect your own AI provider account below.</p>
        )}
        {settings.configured && (
          <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 [&>div]:rounded-2xl [&>div]:bg-white [&>div]:px-4 [&>div]:py-3">
            <KeyValue label="Saved key">
              <span className="font-mono" data-testid="ai-key-mask">
                •••• {settings.keyLast4}
              </span>
            </KeyValue>
            <KeyValue label="Last connection test">
              <span data-testid="ai-last-test">{settings.lastTestResult ? `${AI_TEST_MESSAGES[settings.lastTestResult]}${settings.lastTestedAt ? ` (${formatDateTime(settings.lastTestedAt)})` : ""}` : "Not tested yet"}</span>
            </KeyValue>
          </dl>
        )}
        {settings.configured && (
          <form action={testAction} className="mt-3 flex flex-col gap-2">
            <div>
              <SubmitButton variant="secondary" pendingLabel="Testing…">
                Test connection
              </SubmitButton>
            </div>
            <p className="text-xs leading-5 text-graphite-700">Sends one very small request to your provider with the saved key. Your provider may bill a tiny amount for it.</p>
            {test.message && (
              <Alert tone={test.ok ? "success" : "danger"}>
                <span data-testid="ai-test-result">{test.message}</span>
              </Alert>
            )}
          </form>
        )}
      </HuePanel>

      <Card className="p-5 sm:p-6">
        <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">{settings.configured ? "Change provider, model or key" : "Connect your AI provider"}</h2>
        {!settings.storageReady && (
          <div className="mt-3">
            <Alert tone="warning" title="Keys cannot be saved on this installation yet">
              The server&apos;s encryption key is not set, so a key would not be stored safely and saving is switched off. The assistant keeps working with the built-in engine.
            </Alert>
          </div>
        )}
        <form {...saveForm} className="mt-3 flex flex-col gap-4" autoComplete="off">
          <Field label="Provider" name="providerType" error={save.fieldErrors?.providerType}>
            <Select name="providerType" id="providerType" value={type} onChange={(e) => setType(e.target.value as AiProviderType)}>
              {AI_PROVIDER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {AI_PROVIDER_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Model id" name="model" error={save.fieldErrors?.model} hint={MODEL_HINT[type]}>
            <Input name="model" id="model" defaultValue={v?.model ?? (sameProvider ? (settings.model ?? "") : "")} invalid={Boolean(save.fieldErrors?.model)} required maxLength={120} autoCapitalize="none" spellCheck={false} />
          </Field>
          {type === "openai_compatible" && (
            <Field label="Base URL (optional)" name="baseUrl" error={save.fieldErrors?.baseUrl} hint="Leave empty for OpenAI. For another provider, paste its https address ending in /v1, for example https://api.groq.com/openai/v1.">
              <Input name="baseUrl" id="baseUrl" type="url" inputMode="url" defaultValue={v?.baseUrl ?? (sameProvider ? (settings.baseUrl ?? "") : "")} invalid={Boolean(save.fieldErrors?.baseUrl)} maxLength={300} placeholder="https://" autoCapitalize="none" spellCheck={false} />
            </Field>
          )}
          <Field
            label={sameProvider ? "New API key (leave empty to keep the saved one)" : "API key"}
            name="apiKey"
            error={save.fieldErrors?.apiKey}
            hint="Create a key in your provider's dashboard and paste it here. It is encrypted and never shown again."
          >
            <Input key={saves} name="apiKey" id="apiKey" type="password" autoComplete="off" invalid={Boolean(save.fieldErrors?.apiKey)} maxLength={400} data-testid="ai-key-input" />
          </Field>
          {save.message && <Alert tone={save.ok ? "success" : "danger"}>{save.message}</Alert>}
          <div>
            <SubmitButton pendingLabel="Saving…" disabled={!settings.storageReady}>
              {settings.configured ? "Save changes" : "Save provider"}
            </SubmitButton>
          </div>
        </form>
      </Card>

      {settings.configured && (
        <Card className="p-5 sm:p-6">
          <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">Delete the saved key</h2>
          <p className="mt-1 text-sm text-graphite-700">Removes the provider and its key from DigiTechzo. The assistant goes back to the default engine. This does not cancel anything with your provider.</p>
          <form action={delAction} className="mt-3 flex flex-col gap-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5" checked={confirmDelete} onChange={(e) => setConfirmDelete(e.target.checked)} />
              Yes, delete the saved key
            </label>
            <div>
              <SubmitButton variant="danger" pendingLabel="Deleting…" disabled={!confirmDelete}>
                Delete provider and key
              </SubmitButton>
            </div>
          </form>
        </Card>
      )}
      {del.message && <Alert tone={del.ok ? "success" : "danger"}>{del.message}</Alert>}
    </div>
  );
}
