import type { Metadata } from "next";
import { Alert, PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { describeEngine } from "@/server/assistant/providers/resolve";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getAiSettings } from "@/server/modules/ai-settings";
import { can } from "@/server/tenancy/permissions";
import { AiSettingsForm } from "./form";

export const metadata: Metadata = { title: "AI provider" };

const facts: { icon: IconName; title: string; body: string }[] = [
  { icon: "messages", title: "What the provider receives", body: "The text of your assistant messages and the short results needed to answer (for example order counts and product names)." },
  { icon: "customers", title: "What is never sent", body: "Customer phone numbers, emails, addresses and names from orders are not sent. Passwords, API keys and card numbers are removed before anything leaves." },
  { icon: "lock", title: "Your key", body: "Encrypted before it is stored. After saving, nobody, including you, can read it back here; only its last 4 characters are shown." },
  { icon: "billing", title: "Who bills you", body: "Your provider bills you directly for usage with your key. That usage is recorded here as “your own key” and is not charged by DigiTechzo." },
  { icon: "retry", title: "If the provider is down", body: "The built-in assistant replies instead and says so." },
];

export default async function AiSettingsPage() {
  const { ctx } = await requireContext();
  if (!can(ctx.role, "ai.settings.manage")) {
    return (
      <>
        <PageHeader title="AI provider" />
        <Alert tone="info" title="Only owners and admins can manage the AI provider">
          You can still use the assistant. Ask a workspace owner or admin if the AI provider needs to change.
        </Alert>
      </>
    );
  }
  const db = await getDb();
  const [settings, engine] = await Promise.all([getAiSettings(db, ctx), describeEngine(db, ctx)]);
  return (
    <>
      <PageHeader title="AI provider" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <AiSettingsForm settings={{ ...settings, engine }} />
        <section className="hue-sky h-fit rounded-[var(--radius-card)] bg-hue-soft p-5">
          <h2 className="text-lg font-bold tracking-[-0.02em] text-navy-900">What happens to your data</h2>
          <ul className="mt-4 flex flex-col gap-4 text-sm leading-6 text-graphite-700">
            {facts.map((f) => (
              <li key={f.title} className="flex gap-3">
                <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-hue-ink">
                  <Icon name={f.icon} />
                </span>
                <span>
                  <span className="block font-bold text-navy-900">{f.title}</span>
                  {f.body}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
