import type { Metadata } from "next";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { siteBaseUrl } from "@/components/marketing/metadata";

/** Canonical and Open Graph URLs on marketing pages resolve against the deployment's public address (APP_URL). */
export function generateMetadata(): Metadata {
  return { metadataBase: new URL(siteBaseUrl()) };
}

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <MarketingShell>{children}</MarketingShell>;
}
