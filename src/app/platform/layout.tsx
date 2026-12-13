import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isPlatformEnabled } from "@/lib/platform-flag";

// Staff area: never indexed, never shown to merchants. The proxy already answers 404 when the portal is off;
// this is the second lock (defence in depth).
export const metadata: Metadata = { title: { default: "Platform", template: "%s · Platform" }, robots: { index: false, follow: false } };

export default function PlatformRootLayout({ children }: { children: React.ReactNode }) {
  if (!isPlatformEnabled()) notFound();
  return children;
}
