import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { isDomainError } from "@/server/modules/errors";
import { getStore } from "@/server/modules/stores";
import { can, type Action } from "@/server/tenancy/permissions";
import { ButtonLink, EmptyState, PageHeader, cx } from "@/components/ui";

/** Shared loader for the commerce set-up pages: session, store (404 for another tenant's id) and a role check. */
export async function loadCommercePage(storeId: string, title: string, read: Action) {
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: title }];
  const blocked: ReactNode =
    store.mode !== "native" || !can(ctx.role, read) ? (
      <>
        <PageHeader breadcrumb={crumbs} title={title} />
        <EmptyState
          title={store.mode !== "native" ? "A connected store keeps this on its own platform" : "You do not have access to this page"}
          body={store.mode !== "native" ? "Discounts, delivery, tax and returns for a connected store are managed where the store runs." : "Ask your workspace owner or an admin to change your role."}
          action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>}
        />
      </>
    ) : null;
  return { ctx, db, store, crumbs, blocked, currency: store.currency ?? "INR", timezone: store.timezone ?? "UTC" };
}

const TABS = [
  { key: "settings", label: "Payments and basics" },
  { key: "shipping", label: "Delivery" },
  { key: "tax", label: "Tax, invoices, returns" },
  { key: "discounts", label: "Discount codes" },
] as const;

/** Links between the checkout set-up pages. */
export function CommerceTabs({ storeId, current }: { storeId: string; current: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Checkout set-up" className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1" data-testid="commerce-tabs">
      {TABS.map((t) => (
        <a
          key={t.key}
          href={`/app/stores/${storeId}/${t.key}`}
          aria-current={t.key === current ? "page" : undefined}
          className={cx(
            "inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-sm md:min-h-9",
            t.key === current ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-700 hover:bg-graphite-50",
          )}
        >
          {t.label}
        </a>
      ))}
    </nav>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "on" | "off" }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium",
        tone === "on" ? "border-success-700/30 bg-success-50 text-success-700" : tone === "off" ? "border-graphite-300 bg-graphite-50 text-graphite-700" : "border-graphite-300 text-graphite-700",
      )}
    >
      {children}
    </span>
  );
}
