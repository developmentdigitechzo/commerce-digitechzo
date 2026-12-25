"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Card, Field, Input, KeyValue, SectionTitle, Select } from "@/components/ui";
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
  const [save, saveAction] = useActionState(saveAiSettingsAction, initial);
  const [test, testAction] = useActionState<TestState, FormData>(testAiConnectionAction, initial);
  const [del, delAction] = useActionState(deleteAiSettingsAction, initial);
  const [type, setType] = useState<AiProviderType>((save.values?.providerType as AiProviderType) || settings.providerType || "openai_compatible");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const v = save.values;
  const sameProvider = settings.configured && settings.providerType === type;

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <SectionTitle icon="ai">Right now</SectionTitle>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <KeyValue label="The assistant is answered by">
            <span data-testid="ai-engine">{settings.engine.label}</span>
          </KeyValue>
          {settings.configured && (
            <>
              <KeyValue label="Saved key">
                <span className="font-mono" data-testid="ai-key-mask">
                  •••• {settings.keyLast4}
                </span>
              </KeyValue>
              <KeyValue label="Last connection test">
                <span data-testid="ai-last-test">{settings.lastTestResult ? `${AI_TEST_MESSAGES[settings.lastTestResult]}${settings.lastTestedAt ? ` (${new Date(settings.lastTestedAt).toLocaleString()})` : ""}` : "Not tested yet"}</span>
              </KeyValue>
            </>
          )}
        </dl>
        {settings.configured && (
          <form action={testAction} className="mt-3 flex flex-col gap-2">
            <div>
              <SubmitButton variant="secondary" pendingLabel="Testing…">
                Test connection
              </SubmitButton>
            </div>
            <p className="text-xs text-graphite-500">Sends one very small request to your provider with the saved key. Your provider may bill a tiny amount for it.</p>
            {test.message && (
              <Alert tone={test.ok ? "success" : "danger"}>
                <span data-testid="ai-test-result">{test.message}</span>
              </Alert>
            )}
          </form>
        )}
      </Card>

      <Card className="p-4">
        <SectionTitle>{settings.configured ? "Change provider, model or key" : "Connect your AI provider"}</SectionTitle>
        {!settings.storageReady && (
          <div className="mt-3">
            <Alert tone="warning" title="Keys cannot be saved on this installation yet">
              The server&apos;s encryption key is not set, so a key would not be stored safely and saving is switched off. The assistant keeps working with the built-in engine.
            </Alert>
          </div>
        )}
        <form action={saveAction} className="mt-3 flex flex-col gap-4" autoComplete="off">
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
            <Input name="apiKey" id="apiKey" type="password" autoComplete="off" invalid={Boolean(save.fieldErrors?.apiKey)} maxLength={400} data-testid="ai-key-input" />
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
        <Card className="p-4">
          <SectionTitle>Delete the saved key</SectionTitle>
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
