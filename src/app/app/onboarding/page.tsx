import Link from "@/components/link";
import { requireContext } from "@/server/auth/session";
import { PageHeader, cx } from "@/components/ui";
import { Icon } from "@/components/icons";
import { Scene } from "@/components/art";
import { Helper } from "@/components/living/helper";
import s from "@/components/living/living.module.css";
import { hueClass, type Hue, type SceneName } from "@/lib/page-look";

export const metadata = { title: "Add a store" };

const doors: { href: string; title: string; body: string; cta: string; testId: string; hue: Hue; scene: SceneName }[] = [
  {
    href: "/app/onboarding/create",
    title: "Create a New Store",
    body: "Launch a storefront on DigiTechzo Commerce.",
    cta: "Create store",
    testId: "choose-create",
    hue: "coral",
    scene: "shop",
  },
  {
    href: "/app/onboarding/connect",
    title: "Connect Existing Store",
    body: "Keep your website and connect it. No migration.",
    cta: "Connect store",
    testId: "choose-connect",
    hue: "violet",
    scene: "connect",
  },
];

/** One half of a double door: panels, a handle and a mail slot. */
function Leaf({ side }: { side: "left" | "right" }) {
  return (
    <span className={cx(s.leaf, side === "left" ? s.left : s.right, "relative flex-1 border-2 border-navy-900 bg-hue", side === "left" ? "rounded-tl-[5rem] border-r" : "rounded-tr-[5rem] border-l")}>
      <span className={cx("absolute inset-x-[16%] top-[14%] h-[34%] border-2 border-navy-900/70 bg-white/60", side === "left" ? "rounded-tl-[3.5rem]" : "rounded-tr-[3.5rem]")} />
      <span className="absolute inset-x-[16%] bottom-[10%] h-[30%] rounded-md border-2 border-navy-900/40" />
      <span className={cx("absolute top-[54%] h-3 w-3 rounded-full bg-navy-900", side === "left" ? "right-2" : "left-2")} />
    </span>
  );
}

export default async function OnboardingPage() {
  await requireContext();
  return (
    <>
      <PageHeader title="Add a store" breadcrumb={[{ label: "Stores", href: "/app/stores" }, { label: "Add store" }]} />
      <h2 className="mb-4 text-xl font-bold tracking-[-0.025em] text-navy-900">Pick a door</h2>
      <div className="stagger grid grid-cols-1 gap-4 md:grid-cols-2">
        {doors.map((d) => (
          <Link
            key={d.href}
            href={d.href}
            data-testid={d.testId}
            className={cx(
              hueClass[d.hue],
              s.doorCard,
              "group relative flex items-end gap-4 overflow-hidden rounded-[1.75rem] bg-hue-soft p-4 transition-transform duration-300 ease-spring active:scale-[0.97] sm:p-6 md:flex-col md:items-center md:pt-8 md:text-center",
            )}
          >
            <span aria-hidden="true" className={cx(s.doorway, "relative h-40 w-[8.5rem] shrink-0 md:h-60 md:w-56")}>
              <span className="absolute inset-0 flex items-end justify-center overflow-hidden rounded-t-[5rem] border-2 border-b-0 border-navy-900 bg-white">
                <Scene name={d.scene} className="w-[86%]" />
              </span>
              <span className="absolute inset-0 flex">
                <Leaf side="left" />
                <Leaf side="right" />
              </span>
              <span className="absolute -bottom-2 -left-3 -right-3 h-3 rounded-full bg-navy-900" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col items-start pb-1 md:mt-5 md:items-center">
              <span className="text-xl font-bold leading-6 tracking-[-0.03em] text-navy-900 md:text-2xl md:leading-8">{d.title}</span>
              <span className="mt-1.5 text-sm leading-5 text-graphite-700">{d.body}</span>
              <span className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-navy-900 px-4 text-sm font-semibold text-white">
                {d.cta} <Icon name="next" size="sm" className="transition-transform duration-200 group-hover:translate-x-1" />
              </span>
            </span>
          </Link>
        ))}
      </div>

      <Link
        href="/app/assistant?start=create-store"
        data-testid="choose-chat"
        className="hue-teal group mt-4 flex items-center gap-4 overflow-hidden rounded-[1.75rem] bg-hue-soft p-4 transition-transform duration-300 ease-spring hover:-translate-y-1 active:scale-[0.97] sm:gap-6 sm:px-7"
      >
        <Helper className="w-20 sm:w-28" />
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-bold tracking-[-0.025em] text-navy-900 sm:text-xl">Set up by chat</span>
          <span className="mt-0.5 block text-sm leading-5 text-graphite-700">Tell the assistant your store name and country, by typing or voice. It creates the same draft store.</span>
          <span className="mt-1.5 inline-flex min-h-8 items-center gap-1 text-sm font-semibold text-hue-ink">
            Start chatting <Icon name="next" size="sm" className="transition-transform duration-200 group-hover:translate-x-1" />
          </span>
        </span>
      </Link>
    </>
  );
}
