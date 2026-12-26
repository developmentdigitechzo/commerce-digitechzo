import Link from "@/components/link";
import type { ReactNode } from "react";
import type { Store } from "@/server/db/schema";
import { cx } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { Icon } from "@/components/icons";
import { hueClass, type Hue } from "@/lib/page-look";
import { storeStatusMeta } from "@/lib/status";
import s from "./living.module.css";

/** Striped shop awning in the hue of its parent. Decorative. */
export function Awning({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx(s.awning, className)} />;
}

const NAVY = "var(--color-navy-900)";
export type ShopMood = "open" | "shut" | "linked" | "waiting";

/** A small shopfront that mirrors the saved store state: door open, shutter down, or plugged into a website. Decorative. */
export function ShopWindow({ mood, className }: { mood: ShopMood; className?: string }) {
  const awake = mood === "open" || mood === "linked";
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 120 84" className={cx("art", className)}>
      <rect x="10" y="4" width="100" height="74" rx="10" fill="var(--h-soft)" />
      <rect x="18" y="16" width="52" height="36" rx="7" fill="#fff" />
      <g className="animate-bob">
        {awake ? (
          <>
            <circle cx="35" cy="32" r="3.2" fill={NAVY} className="animate-blink" />
            <circle cx="53" cy="32" r="3.2" fill={NAVY} className="animate-blink" />
            <path d="M38 40q6 5 12 0" fill="none" stroke={NAVY} strokeWidth="3" strokeLinecap="round" />
          </>
        ) : (
          <>
            <path d="M31 33q4 3 8 0M49 33q4 3 8 0" fill="none" stroke={NAVY} strokeWidth="3" strokeLinecap="round" />
            <circle cx="44" cy="42" r="2.4" fill={NAVY} />
          </>
        )}
      </g>
      <rect x="78" y="18" width="24" height="60" rx="5" fill={NAVY} />
      {mood === "open" && (
        <>
          <rect x="78" y="18" width="24" height="60" rx="5" fill="#ffe7a8" />
          <path d="M78 23a5 5 0 0 1 5-5h4l-3 60h-1a5 5 0 0 1-5-5z" fill={NAVY} />
          <circle cx="93" cy="30" r="4" fill="#ffb52e" className="animate-twinkle" />
        </>
      )}
      {mood === "shut" && (
        <g className={s.shutter}>
          <rect x="14" y="12" width="92" height="50" rx="5" fill="var(--h)" />
          <path d="M16 22h88M16 32h88M16 42h88M16 52h88" stroke="var(--h-ink)" strokeOpacity="0.35" strokeWidth="2.5" />
          <rect x="52" y="55" width="16" height="4" rx="2" fill="var(--h-ink)" />
        </g>
      )}
      {(mood === "linked" || mood === "waiting") && (
        <>
          <path d="M90 34v12" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          <rect x="84" y="44" width="12" height="12" rx="3" fill="var(--h)" />
          <path d="M90 56v14q0 9 14 9h16" fill="none" stroke={mood === "linked" ? "var(--h)" : "#c9ced6"} strokeWidth="4" strokeLinecap="round" strokeDasharray={mood === "linked" ? "8 6" : "2 8"} className={mood === "linked" ? "animate-dash" : undefined} />
        </>
      )}
    </svg>
  );
}

export const shopMood = (store: Pick<Store, "mode" | "status">): ShopMood =>
  store.mode === "native" ? (store.status === "active" ? "open" : "shut") : store.status === "active" ? "linked" : "waiting";

const STREET: Hue[] = ["pink", "marigold", "violet", "teal", "coral", "sky", "green"];
export const streetHue = (i: number): Hue => STREET[i % STREET.length]!;

export const platformLabel = { native: "DigiTechzo", custom: "Custom website", woocommerce: "WooCommerce", shopify: "Shopify" } as const;

/** One shop on the street. The whole card opens the store; `children` holds facts, `action` a second real link. */
export function StreetShop({ store, hue, children, action }: { store: Store; hue: Hue; children?: ReactNode; action?: ReactNode }) {
  return (
    <li
      className={cx(
        hueClass[hue],
        "group/shop relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-graphite-200 bg-white shadow-e1",
        "transition-[transform,box-shadow] duration-300 ease-spring hover:-translate-y-1 hover:shadow-e3 active:scale-[0.98]",
      )}
    >
      <Awning />
      <div className="flex flex-1 items-end justify-between gap-2 px-4 pt-3">
        <div className="min-w-0 self-start pb-3">
          <Link href={`/app/stores/${store.id}`} className="block break-words text-lg font-bold leading-6 tracking-[-0.02em] text-navy-900 after:absolute after:inset-0 after:content-['']">
            {store.name}
          </Link>
          <p className="mb-2 mt-0.5 flex items-center gap-1 text-[0.8125rem] text-graphite-600">
            <Icon name={store.mode === "native" ? "stores" : "integrations"} size="sm" /> {platformLabel[store.platform]}
          </p>
          <StatusBadge meta={storeStatusMeta[store.status]} />
        </div>
        <ShopWindow mood={shopMood(store)} className="w-32 shrink-0" />
      </div>
      {(children || action) && (
        <div className="flex min-h-14 items-center justify-between gap-3 bg-hue-soft px-4 py-2 text-sm text-graphite-700">
          <div className="min-w-0">{children}</div>
          {action}
        </div>
      )}
    </li>
  );
}

/** Row of shops. On phones it is a simple column, so every shop is one thumb away. */
export function Street({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <ul className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid={testId}>
      {children}
    </ul>
  );
}

/** The empty plot at the end of the street. */
export function EmptyPlot({ href, label, hint }: { href: string; label: string; hint: string }) {
  return (
    <li>
      <Link
        href={href}
        className="group flex h-full min-h-32 items-center gap-4 rounded-[var(--radius-card)] border-2 border-dashed border-graphite-300 px-5 py-4 transition-[transform,border-color,background-color] duration-200 ease-spring hover:border-navy-900 hover:bg-white active:scale-[0.98]"
      >
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-white transition-transform duration-300 ease-spring group-hover:rotate-90">
          <Icon name="add" size="lg" />
        </span>
        <span>
          <span className="block text-base font-bold text-navy-900">{label}</span>
          <span className="mt-0.5 block text-sm text-graphite-600">{hint}</span>
        </span>
      </Link>
    </li>
  );
}
