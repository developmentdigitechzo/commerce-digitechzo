import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { NavProgress } from "@/components/nav-progress";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DigiTechzo Commerce — Commerce, Connected.", template: "%s · DigiTechzo Commerce" },
  description:
    "The intelligent operating platform for modern commerce. Create a new store or connect your existing store to automation and commerce intelligence.",
  applicationName: "DigiTechzo Commerce",
  appleWebApp: { capable: true, title: "DigiTechzo", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#ffffff" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Pages must render per request so Next can stamp the per-request CSP nonce on its inline scripts.
  await connection();
  return (
    <html lang="en">
      <body>
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
