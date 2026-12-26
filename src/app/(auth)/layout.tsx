import Link from "@/components/link";
import { Logo } from "@/components/ui";
import { Scene, ShopBuddy } from "@/components/art";

/** Floating scenes around the mascot; the dashed thread shows them connected. Decorative. */
const orbit = [
  { scene: "orders", hue: "hue-coral", at: "left-[4%] top-[8%]", delay: "" },
  { scene: "delivery", hue: "hue-sky", at: "right-[4%] top-[4%]", delay: "[animation-delay:900ms]" },
  { scene: "customers", hue: "hue-violet", at: "left-[2%] bottom-[10%]", delay: "[animation-delay:1600ms]" },
  { scene: "money", hue: "hue-green", at: "right-[2%] bottom-[6%]", delay: "[animation-delay:2300ms]" },
] as const;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-stage relative flex min-h-dvh flex-col bg-navy-950 lg:grid lg:grid-cols-[1.1fr_1fr]">
      <div className="relative flex flex-col overflow-hidden px-6 pt-5 text-white lg:p-10">
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(36rem_28rem_at_50%_60%,#12605f_0%,transparent_70%),radial-gradient(24rem_20rem_at_0%_100%,#4a2a7a_0%,transparent_70%),radial-gradient(26rem_20rem_at_100%_0%,#7a3a2a_0%,transparent_65%)] opacity-80"
        />
        <Link href="/" className="on-dark relative inline-flex min-h-11 items-center self-start rounded-lg text-white [&_span_span]:text-white/75" aria-label="DigiTechzo Commerce home">
          <Logo />
        </Link>

        <div aria-hidden="true" className="relative mx-auto flex h-44 w-full max-w-md items-end justify-center sm:h-56 lg:h-auto lg:max-w-xl lg:flex-1 lg:items-center">
          <svg viewBox="0 0 400 300" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
            <path d="M60 60C140 60 120 150 200 150S260 50 340 50M60 240C140 240 120 150 200 150s60 100 140 100" fill="none" stroke="#fff" strokeOpacity="0.4" strokeWidth="2" strokeDasharray="6 14" strokeLinecap="round" className="animate-dash" vectorEffect="non-scaling-stroke" />
          </svg>
          {orbit.map((o) => (
            <span key={o.scene} className={`${o.hue} ${o.at} ${o.delay} absolute animate-float rounded-2xl bg-hue-soft p-1.5 shadow-e4 lg:rounded-3xl lg:p-3`}>
              <Scene name={o.scene} className="h-11 sm:h-14 lg:h-20" />
            </span>
          ))}
          <ShopBuddy className="relative h-40 animate-pop sm:h-52 lg:h-72" />
        </div>

        <p className="relative hidden text-[clamp(2.25rem,3.6vw,3.75rem)] font-bold leading-[1.02] tracking-[-0.04em] lg:block">Commerce, Connected.</p>
      </div>

      <div className="relative z-10 -mt-3 flex flex-1 flex-col items-center rounded-t-[var(--radius-panel)] bg-white px-5 pb-10 pt-3 lg:mt-0 lg:justify-center lg:overflow-y-auto lg:rounded-l-[2.5rem] lg:rounded-tr-none lg:px-10 lg:py-12">
        <span aria-hidden="true" className="mb-1 h-1 w-10 rounded-full bg-graphite-200 lg:hidden" />
        <main className="w-full max-w-[26rem] animate-rise-in [&>section]:rounded-none [&>section]:border-0 [&>section]:p-0 [&>section]:pt-5 [&>section]:shadow-none [&_h1]:text-[2rem] [&_h1]:font-bold [&_h1]:leading-10">{children}</main>
      </div>
    </div>
  );
}
