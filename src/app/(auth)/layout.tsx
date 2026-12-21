import Link from "next/link";
import { Logo } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-hidden bg-canvas px-5 pb-10 pt-10 sm:pt-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[28rem] bg-[radial-gradient(44rem_22rem_at_50%_-6rem,var(--color-accent-50),transparent_70%)]"
      />
      <Link href="/" className="relative mb-8 inline-flex min-h-11 items-center rounded-lg text-navy-900 sm:mb-10" aria-label="DigiTechzo Commerce home">
        <Logo />
      </Link>
      <main className="relative w-full max-w-[26.5rem] animate-rise-in [&>section]:rounded-[var(--radius-panel)] [&>section]:shadow-e3">{children}</main>
      <p className="relative mt-8 text-center text-xs text-graphite-500">Commerce, Connected.</p>
    </div>
  );
}
