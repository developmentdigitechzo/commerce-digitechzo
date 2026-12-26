"use client";

import Link from "@/components/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { StoreInViewProvider, useStoreInView } from "@/components/store-in-view";
import { createPortal } from "react-dom";
import { cx } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { hueClass, pageLook } from "@/lib/page-look";

/** Minimal store info the shell needs (no secrets; ids are already in URLs). */
export interface NavStore {
  id: string;
  name: string;
  mode: "native" | "connected";
  platform?: string;
}

/** Role-based visibility of workspace items (computed on the server; every action is still authorized there). */
export interface NavVisibility {
  showUsage?: boolean;
  showTeam?: boolean;
  showActivity?: boolean;
  showReports?: boolean;
}

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Active only on an exact path match. */
  exact?: boolean;
  /** Extra path prefixes that also mark this item active. */
  also?: string[];
}

/**
 * Shell links use prefetch={false}: the grouped nav renders about 16 dynamic routes, and viewport prefetch
 * would server-render every one of them on each page load (and keep the network busy).
 */
const STORE_PATH = /^\/app\/stores\/([0-9a-f-]{36})(?:\/|$)/;

/**
 * The store the current page is about (from the URL), else the last one opened, else the active store of the session.
 * Worked out ONCE for the whole shell: header, menus and the assistant can never disagree about which store is open.
 */
export function StoreContextProvider({ stores, activeStoreId, children }: { stores: NavStore[]; activeStoreId: string | null; children: ReactNode }) {
  const pathname = usePathname();
  const fromPath = STORE_PATH.exec(pathname)?.[1] ?? null;
  // The shell is not rendered again on every page, so it remembers the last store opened; a new active store from the server wins.
  const [last, setLast] = useState<{ id: string | null; active: string | null }>({ id: fromPath, active: activeStoreId });
  if (activeStoreId !== last.active) setLast({ id: fromPath, active: activeStoreId });
  else if (fromPath && fromPath !== last.id) setLast({ ...last, id: fromPath });
  const store = stores.find((s) => s.id === (fromPath ?? last.id)) ?? stores.find((s) => s.id === activeStoreId) ?? null;
  return <StoreInViewProvider value={store ? { id: store.id, name: store.name } : null}>{children}</StoreInViewProvider>;
}

function useContextStore<S extends { id: string }>(stores: S[]): S | null {
  const inView = useStoreInView();
  return stores.find((s) => s.id === inView?.id) ?? null;
}

/**
 * Only modules that exist today appear here: no dead links, no "coming soon" items (UI spec §4).
 * Store-scoped items follow the store in context (DESIGN.md f2). Extend a group when a module ships.
 */
function buildGroups(store: NavStore | null, vis: NavVisibility = {}): { label: string; items: NavItem[] }[] {
  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: "Workspace",
      items: [
        { href: "/app", label: "Overview", icon: "overview", exact: true },
        { href: ASSISTANT_HREF, label: "Assistant", icon: "ai" },
        { href: "/app/stores", label: "Stores", icon: "stores", exact: true, also: ["/app/onboarding"] },
        ...(vis.showUsage ? [{ href: "/app/usage", label: "Usage", icon: "activity" } as NavItem] : []),
        ...(vis.showTeam ? [{ href: "/app/team", label: "Team", icon: "team" } as NavItem] : []),
        ...(vis.showActivity ? [{ href: "/app/settings/activity", label: "Activity", icon: "info" } as NavItem] : []),
      ],
    },
  ];
  if (store) {
    const base = `/app/stores/${store.id}`;
    const items: NavItem[] = [
      { href: base, label: "Store overview", icon: "home", exact: true },
      { href: `${base}/dashboard`, label: "Dashboard", icon: "analytics" },
      ...(vis.showReports && store.mode === "native" ? [{ href: `${base}/reports`, label: "Reports", icon: "analytics" } as NavItem] : []),
    ];
    if (store.platform === "woocommerce") items.push({ href: `${base}/integration`, label: "Connection", icon: "integrations" });
    if (store.mode === "native") {
      items.push(
        { href: `${base}/products`, label: "Products", icon: "products" },
        { href: `${base}/orders`, label: "Orders", icon: "orders" },
        { href: `${base}/storefront`, label: "Storefront", icon: "storefront" },
        { href: `${base}/design`, label: "Homepage design", icon: "layers" },
        { href: `${base}/template`, label: "Template", icon: "template" },
        { href: `${base}/brand`, label: "Brand profile", icon: "ai" },
        { href: `${base}/domains`, label: "Domains", icon: "globe" },
        { href: `${base}/blog`, label: "Blog", icon: "docs" },
        { href: `${base}/seo`, label: "Search settings", icon: "search" },
        { href: `${base}/settings`, label: "Checkout settings", icon: "settings" },
      );
    }
    groups.push({ label: store.name, items });
  }
  groups.push({
    label: "Connections",
    items: [
      { href: "/app/developers", label: "Developer Center", icon: "developers" },
      { href: "/app/settings/ai", label: "AI provider", icon: "settings" },
    ],
  });
  return groups;
}

function isActive(pathname: string, i: NavItem) {
  const match = (href: string, exact?: boolean) => (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`));
  return match(i.href, i.exact) || (i.also ?? []).some((p) => match(p));
}

export function NavLinks({
  stores = [],
  collapsed = false,
  ...vis
}: {
  stores?: NavStore[];
  collapsed?: boolean;
} & NavVisibility) {
  const pathname = usePathname();
  const store = useContextStore(stores);
  const groups = buildGroups(store, vis);
  return (
    <nav aria-label="Main navigation" className="flex flex-col gap-5 px-3 py-2">
      {groups.map((g, gi) => (
        <div key={`${g.label}-${gi}`}>
          <div
            className={cx(
              "mb-1 truncate px-3 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-graphite-500",
              collapsed && "lg:sr-only",
            )}
          >
            {g.label}
          </div>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const active = isActive(pathname, i);
              return (
                <li key={i.href}>
                  <Link
                    prefetch={false}
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? i.label : undefined}
                    className={cx(
                      hueClass[pageLook(i.href).hue],
                      "group relative flex min-h-11 items-center gap-3 rounded-xl px-2 text-sm transition-colors duration-150 lg:min-h-10",
                      collapsed && "lg:justify-center lg:px-0",
                      active
                        ? "bg-hue-soft font-semibold text-navy-900"
                        : "font-medium text-graphite-600 hover:bg-graphite-100 hover:text-graphite-900",
                    )}
                  >
                    <span
                      className={cx(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-hue-ink transition-transform duration-300 ease-spring group-hover:-rotate-6 group-hover:scale-110",
                        active ? "bg-white shadow-e1" : "bg-hue-soft",
                      )}
                    >
                      <Icon name={i.icon} size="sm" />
                    </span>
                    <span className={cx("truncate", collapsed && "lg:sr-only")}>{i.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const COLLAPSE_COOKIE = "dtz_sidebar";

/** Desktop rail toggle. Stores a UI-only preference cookie (no identity) read by the layout on the server. */
export function SidebarToggle({ collapsed }: { collapsed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-busy={pending}
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-pressed={collapsed}
      onClick={() => {
        document.cookie = `${COLLAPSE_COOKIE}=${collapsed ? "expanded" : "collapsed"}; path=/app; max-age=31536000; samesite=lax`;
        start(() => router.refresh());
      }}
      className="hidden disabled:animate-pulse h-9 w-9 shrink-0 items-center justify-center rounded-lg text-graphite-500 transition-colors duration-150 hover:bg-graphite-100 hover:text-graphite-900 lg:flex"
    >
      <Icon name={collapsed ? "uncollapse" : "collapse"} />
    </button>
  );
}

/** Route of the AI assistant ("Chat Everything"). Built by the assistant module; the shell only links to it. */
export const ASSISTANT_HREF = "/app/assistant";

/**
 * Raised centre tab for the AI assistant. Deliberately its own component so the assistant launcher
 * (sheet/overlay) can replace the plain link after merge without touching the rest of the tab bar.
 */
export function AssistantTabButton({ active }: { active: boolean }) {
  return (
    <Link
      prefetch={false}
      href={ASSISTANT_HREF}
      aria-current={active ? "page" : undefined}
      className="group flex min-h-16 flex-col items-center justify-end gap-0.5 pb-1.5 text-[0.6875rem] font-medium text-graphite-600"
    >
      <span
        className={cx(
          "-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-b from-accent-500 to-accent-700 text-white shadow-e3 ring-4 ring-white transition-transform duration-300 ease-spring group-active:scale-90",
          active && "from-navy-800 to-navy-950",
        )}
      >
        <Icon name="ai" size="lg" className="animate-bob" />
      </span>
      <span className={cx(active && "text-navy-900")}>Assistant</span>
    </Link>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      prefetch={false}
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cx(
        hueClass[pageLook(item.href).hue],
        "group flex min-h-16 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium transition-colors duration-150",
        active ? "font-semibold text-navy-900" : "text-graphite-600",
      )}
    >
      <span className={cx("flex h-8 w-14 items-center justify-center rounded-full transition-[transform,background-color] duration-300 ease-spring group-active:scale-90", active && "animate-pop bg-hue-soft text-hue-ink")}>
        <Icon name={item.icon} />
      </span>
      {item.label}
    </Link>
  );
}

/**
 * Mobile tab bar (below md): four destinations, a raised centre Assistant action and "More" (bottom sheet with
 * everything else). Labels always visible; 64px bar plus the safe-area inset.
 */
export function BottomNav({
  stores = [],
  ...vis
}: { stores?: NavStore[] } & NavVisibility) {
  const pathname = usePathname();
  const store = useContextStore(stores);
  const [sheet, setSheet] = useState(false);
  const native = store?.mode === "native";
  const left: NavItem[] = [
    { href: "/app", label: "Home", icon: "home", exact: true },
    native
      ? { href: `/app/stores/${store!.id}/orders`, label: "Orders", icon: "orders" }
      : { href: "/app/stores", label: "Stores", icon: "stores", exact: true, also: ["/app/onboarding"] },
  ];
  const right: NavItem[] = [
    native
      ? { href: `/app/stores/${store!.id}/products`, label: "Products", icon: "products" }
      : store
        ? { href: `/app/stores/${store.id}`, label: "Store", icon: "storefront", exact: true }
        : { href: "/app/developers", label: "Developers", icon: "developers" },
  ];
  const inBar = [...left, ...right].map((i) => i.href);
  return (
    <>
      <nav
        aria-label="Quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-graphite-200/80 bg-white/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150 md:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {left.map((i) => (
            <li key={i.href}>
              <TabLink item={i} active={isActive(pathname, i)} />
            </li>
          ))}
          <li>
            <AssistantTabButton active={pathname === ASSISTANT_HREF || pathname.startsWith(`${ASSISTANT_HREF}/`)} />
          </li>
          {right.map((i) => (
            <li key={i.href}>
              <TabLink item={i} active={isActive(pathname, i)} />
            </li>
          ))}
          <li>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={sheet}
              onClick={() => setSheet(true)}
              className="flex min-h-16 w-full flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium text-graphite-500"
            >
              <span className="flex h-8 w-14 items-center justify-center rounded-full">
                <Icon name="more" />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>
      <MoreSheet open={sheet} onClose={() => setSheet(false)} groups={buildGroups(store, vis)} exclude={inBar} />
    </>
  );
}

/** Bottom sheet (native <dialog>: focus trap, Escape, focus return) listing every destination not in the tab bar. */
function MoreSheet({
  open,
  onClose,
  groups,
  exclude,
}: {
  open: boolean;
  onClose: () => void;
  groups: { label: string; items: NavItem[] }[];
  exclude: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) onClose();
  }
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label="More"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-[var(--radius-panel)] bg-canvas p-0 pb-[env(safe-area-inset-bottom)] shadow-e4 open:animate-rise-in md:hidden"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between bg-canvas/95 px-5 pb-2 pt-3 backdrop-blur">
        <span aria-hidden="true" className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-graphite-300" />
        <h2 className="pt-3 text-title text-navy-900">More</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="mt-2 flex h-11 w-11 items-center justify-center rounded-full text-graphite-600 hover:bg-graphite-100"
        >
          <Icon name="close" />
        </button>
      </div>
      {/* Close on the tap itself, also when the tapped page is already open. */}
      <div className="space-y-5 px-4 pb-6 pt-1" onClick={(e) => (e.target as Element).closest("a[href]") && onClose()}>
        {groups.map((g, gi) => {
          const items = g.items.filter((i) => !exclude.includes(i.href));
          if (items.length === 0) return null;
          return (
            <section key={`${g.label}-${gi}`}>
              <h3 className="mb-1.5 px-2 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-graphite-500">{g.label}</h3>
              <ul className="stagger grid grid-cols-3 gap-2.5 min-[420px]:grid-cols-4">
                {items.map((i) => (
                  <li key={i.href} className={hueClass[pageLook(i.href).hue]}>
                    <Link
                      prefetch={false}
                      href={i.href}
                      aria-current={isActive(pathname, i) ? "page" : undefined}
                      className="flex h-full min-h-24 flex-col items-center justify-start gap-2 rounded-2xl bg-hue-soft px-1.5 py-3 text-center text-xs font-semibold leading-4 text-navy-900 transition-transform duration-200 ease-spring active:scale-95 aria-[current=page]:ring-2 aria-[current=page]:ring-hue-ink"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-hue-ink shadow-e1">
                        <Icon name={i.icon} />
                      </span>
                      {i.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </dialog>
  );
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Accessible mobile/tablet drawer: modal dialog with a real focus trap, inert background,
 * Escape to close, scroll lock and focus returned to the menu button.
 */
export function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [lastPath, setLastPath] = useState(pathname);

  // Close the drawer after navigation.
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const triggerEl = trigger.current;
    const returnTo = opener.current ?? triggerEl;
    const focusables = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.getClientRects().length > 0);

    // Make everything behind the drawer inert (not focusable, not exposed to assistive tech).
    const made: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el.hasAttribute("data-drawer-root") || el.tagName === "SCRIPT" || el.tagName === "NEXT-ROUTE-ANNOUNCER") continue;
      if (!el.hasAttribute("inert")) {
        el.setAttribute("inert", "");
        made.push(el);
      }
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusables()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && !!panel.current?.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = (e: MediaQueryListEvent) => e.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    return () => {
      document.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
      made.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = prevOverflow;
      opener.current = null;
      (returnTo && document.contains(returnTo) ? returnTo : triggerEl)?.focus();
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={trigger}
        type="button"
        aria-label="Open navigation"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          opener.current = trigger.current;
          setOpen(true);
        }}
        className="-ml-1.5 flex h-11 w-11 items-center justify-center rounded-lg text-graphite-700 transition-colors duration-150 hover:bg-graphite-100"
      >
        <Icon name="menu" />
      </button>
      {/* Portal: the sticky header uses backdrop-filter, which would otherwise become the
          containing block for this fixed overlay and clip it to the header's height. */}
      {open &&
        createPortal(
          <div data-drawer-root className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Navigation">
            <div aria-hidden="true" className="absolute inset-0 animate-fade-in bg-navy-950/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
            <div
              ref={panel}
              onClick={(e) => (e.target as Element).closest("a[href]") && setOpen(false)}
              className="relative flex h-full w-80 max-w-[86vw] animate-slide-in flex-col overflow-y-auto rounded-r-[var(--radius-dialog)] bg-white shadow-e4"
            >
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setOpen(false)}
                className="absolute right-2 top-2.5 z-10 flex h-11 w-11 items-center justify-center rounded-lg text-graphite-500 hover:bg-graphite-100 hover:text-graphite-900"
              >
                <Icon name="close" />
              </button>
              {children}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

const SECTION_TITLES: [RegExp, string][] = [
  [/^\/app\/assistant/, "Assistant"],
  [/^\/app\/onboarding/, "Add store"],
  [/^\/app\/developers/, "Developer Center"],
  [/^\/app\/stores\/[^/]+\/products/, "Products"],
  [/^\/app\/stores\/[^/]+\/orders/, "Orders"],
  [/^\/app\/stores\/[^/]+\/storefront/, "Storefront"],
  [/^\/app\/stores\/[^/]+\/design/, "Homepage design"],
  [/^\/app\/stores\/[^/]+\/dashboard/, "Dashboard"],
  [/^\/app\/stores\/[^/]+\/integration/, "Connection"],
  [/^\/app\/usage/, "Usage"],
  [/^\/app\/team/, "Team"],
  [/^\/app\/stores\/[^/]+\/template/, "Template"],
  [/^\/app\/stores\/[^/]+\/brand/, "Brand profile"],
  [/^\/app\/stores\/[^/]+\/domains/, "Domains"],
  [/^\/app\/stores\/[^/]+\/seo/, "Search settings"],
  [/^\/app\/stores\/[^/]+\/settings/, "Checkout settings"],
  [/^\/app\/stores\/[^/]+$/, "Store"],
  [/^\/app\/stores$/, "Stores"],
  [/^\/app$/, "Overview"],
];

/** Compact top-bar title on phones (app-style). Decorative: the page's own h1 stays the real heading. */
export function TopBarTitle() {
  const pathname = usePathname();
  const title = SECTION_TITLES.find(([re]) => re.test(pathname))?.[1] ?? "";
  return (
    <span aria-hidden="true" className="truncate text-[1.0625rem] font-semibold tracking-[-0.01em] text-navy-900 sm:hidden">
      {title}
    </span>
  );
}
