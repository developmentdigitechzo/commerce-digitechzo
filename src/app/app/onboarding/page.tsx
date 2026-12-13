import Link from "next/link";
import { requireContext } from "@/server/auth/session";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Add a store" };

const choices = [
  {
    href: "/app/onboarding/create",
    title: "Create a New Store",
    body: "Launch and manage a new storefront on DigiTechzo Commerce.",
    cta: "Create store",
    testId: "choose-create",
  },
  {
    href: "/app/onboarding/connect",
    title: "Connect Existing Store",
    body: "Keep your current website and connect it to DigiTechzo Commerce. No migration required.",
    cta: "Connect store",
    testId: "choose-connect",
  },
];

export default async function OnboardingPage() {
  await requireContext();
  return (
    <>
      <PageHeader
        eyebrow="Get started"
        title="How would you like to start?"
        description="Both paths use the same workspace. You can add more stores later."
      />
      <div className="grid gap-4 md:grid-cols-2">
        {choices.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            data-testid={c.testId}
            className="group flex flex-col rounded-[var(--radius-card)] border border-graphite-200 bg-white p-6 transition-colors hover:border-navy-900"
          >
            <h2 className="text-lg font-semibold text-navy-900">{c.title}</h2>
            <p className="mt-2 flex-1 text-sm text-graphite-700">{c.body}</p>
            <span className="mt-6 text-sm font-medium text-accent-700 group-hover:underline">{c.cta} →</span>
          </Link>
        ))}
      </div>
    </>
  );
}
