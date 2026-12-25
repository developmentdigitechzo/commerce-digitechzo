import type { Metadata } from "next";
import { Alert, Card, PageHeader, SectionTitle } from "@/components/ui";
import { describeEngine } from "@/server/assistant/providers/resolve";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getAiSettings } from "@/server/modules/ai-settings";
import { can } from "@/server/tenancy/permissions";
import { AiSettingsForm } from "./form";

export const metadata: Metadata = { title: "AI provider" };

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
      <PageHeader
        title="AI provider"
        description="The assistant works out of the box with a built-in engine. If you want it to understand free-form Tamil, Tanglish and English better, connect your own AI provider account here."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <AiSettingsForm settings={{ ...settings, engine }} />
        <Card className="h-fit p-4 text-sm text-graphite-700">
          <SectionTitle icon="info">What happens to your data</SectionTitle>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
            <li>The provider you choose receives the text of your assistant messages and the short results needed to answer (for example order counts and product names).</li>
            <li>Customer phone numbers, emails, addresses and names from orders are not sent. Passwords, API keys and card numbers are removed before anything leaves.</li>
            <li>Your key is encrypted before it is stored. After saving, nobody — including you — can read it back here; only its last 4 characters are shown.</li>
            <li>Your provider bills you directly for usage with your key. That usage is recorded here as “your own key” and is not charged by DigiTechzo.</li>
            <li>If your provider does not answer, the built-in assistant replies instead and says so.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
