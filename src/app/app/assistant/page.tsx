import type { Metadata } from "next";
import { AssistantChat } from "@/components/assistant/chat";
import { PageHeader } from "@/components/ui";
import { requireContext } from "@/server/auth/session";

export const metadata: Metadata = { title: "Assistant" };

const STARTERS: Record<string, string> = { "create-store": "Create my store" };

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  await requireContext();
  const { start } = await searchParams;
  return (
    <>
      <PageHeader title="Assistant" description="Run your store by chat or voice note. Everything here can also be done from the normal screens." />
      <AssistantChat variant="page" initialPrompt={start ? STARTERS[start] : undefined} />
    </>
  );
}
