import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { PageHeader } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";

export const metadata = { title: "Add a store" };

const choices: { href: string; title: string; body: string; cta: string; testId: string; icon: IconName }[] = [
  {
    href: "/app/onboarding/create",
    title: "Create a New Store",
    body: "Launch a storefront on DigiTechzo Commerce.",
    cta: "Create store",
    testId: "choose-create",
    icon: "stores",
  },
  {
    href: "/app/onboarding/connect",
    title: "Connect Existing Store",
    body: "Keep your website and connect it. No migration.",
    cta: "Connect store",
    testId: "choose-connect",
    icon: "integrations",
  },
  {
    href: "/app/assistant?start=create-store",
    title: "Set up by chat",
    body: "Tell the assistant your store name and country, by typing or voice. It creates the same draft store.",
    cta: "Start chatting",
    testId: "choose-chat",
    icon: "ai",
  },
];

export default async function OnboardingPage() {
  await requireContext();
  return (
    <>
      <PageHeader title="Add a store" breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Add store" }]} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {choices.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            data-testid={c.testId}
            className="group flex min-h-11 items-start gap-4 rounded-[var(--radius-card)] border border-graphite-200 bg-white p-5 transition-colors hover:border-navy-900"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-navy-900 text-white">
              <Icon name={c.icon} size="lg" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-base font-semibold text-navy-900">{c.title}</span>
              <span className="mt-1 text-sm text-graphite-700">{c.body}</span>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent-700 group-hover:underline">
                {c.cta} <Icon name="next" size="sm" />
              </span>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
