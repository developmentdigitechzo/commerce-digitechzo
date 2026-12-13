import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "DigiTechzo Commerce — Commerce, Connected.", template: "%s · DigiTechzo Commerce" },
  description:
    "The intelligent operating platform for modern commerce. Create a new store or connect your existing store to automation and commerce intelligence.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0b1b33" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
