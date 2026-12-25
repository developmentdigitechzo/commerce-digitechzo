import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { can } from "@/server/tenancy/permissions";
import { getStore } from "@/server/modules/stores";
import { getCommerceSettings, platformExpiryMinutes } from "@/server/modules/order-settings";
import { getCommerceReview } from "@/server/modules/commerce-review";
import { isDomainError } from "@/server/modules/errors";
import { onlinePaymentProviderId } from "@/server/payments";
import { Icon, type IconName } from "@/components/icons";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { minorToMajorString } from "@/lib/money";
import { SettingsForm } from "./settings-form";
import { CommerceTabs } from "../commerce-shared";

export const metadata = { title: "Checkout settings" };

export default async function CommerceSettingsPage({ params }: { params: Promise<{ storeId: string }> }) {
  const { storeId } = await params;
  const { ctx } = await requireContext();
  const db = await getDb();
  const store = await getStore(db, ctx, storeId).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const crumbs = [{ label: "Stores", href: "/app/stores" }, { label: store.name, href: `/app/stores/${store.id}` }, { label: "Checkout settings" }];
  if (store.mode !== "native" || !can(ctx.role, "orders.read")) {
    return (
      <>
        <PageHeader breadcrumb={crumbs} title="Checkout settings" />
        <EmptyState
          title={store.mode !== "native" ? "Connected stores keep their own checkout" : "You do not have access to these settings"}
          body={store.mode !== "native" ? "Shipping, tax and payment for a connected store are managed on its own platform." : "Ask your workspace owner or an admin to change your role."}
          action={<ButtonLink href={`/app/stores/${store.id}`} variant="secondary">Back to store</ButtonLink>}
        />
      </>
    );
  }
  const [s, review] = await Promise.all([getCommerceSettings(db, ctx, store.id), getCommerceReview(db, ctx, store.id)]);
  const currency = store.currency ?? "INR";
  return (
    <>
      <PageHeader
        breadcrumb={crumbs}
        title="Checkout settings"
        description="You decide shipping, tax and the ways customers can pay. Nothing is pre-filled for you: until you turn something on, it is off."
        actions={<ButtonLink href={`/app/stores/${store.id}/orders`} variant="secondary">View orders</ButtonLink>}
      />
      <CommerceTabs storeId={store.id} current="settings" />
      <div className="flex flex-col gap-8">
            <SettingsForm
              storeId={store.id}
              currency={currency}
              canEdit={can(ctx.role, "store.update")}
              onlineAvailable={onlinePaymentProviderId() !== null}
              defaultExpiryMinutes={platformExpiryMinutes()}
              initial={{
                shippingFlat: minorToMajorString(s.shippingFlatMinor, currency),
                freeShippingOver: s.freeShippingOverMinor === null ? "" : minorToMajorString(s.freeShippingOverMinor, currency),
                taxPercent: String(s.taxRateBp / 100),
                taxInclusive: s.taxInclusive,
                codEnabled: s.codEnabled,
                onlinePaymentEnabled: s.onlinePaymentEnabled,
                unpaidExpiryMinutes: s.unpaidOrderExpiryMinutes === null ? "" : String(s.unpaidOrderExpiryMinutes),
                reviewedAt: review ? formatDateTime(review.shippingTaxReviewedAt, store.timezone) : null,
              }}
            />
        <section className="hue-violet">
          <h2 className="text-headline text-navy-900">Not available yet</h2>
          <p className="mt-1 text-sm text-graphite-700">On the shelf, not in the shop yet.</p>
          <ul className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3" data-testid="planned-list">
            <Planned icon="billing" title="Online payment provider" body="Card, UPI and wallet payments. No provider is connected; needs your approval first." />
            <Planned icon="shipping" title="Couriers and live shipping rates" body="You set your own zones and rates under Delivery. Courier bookings, labels and live carrier prices are not connected." />
            <Planned icon="page" title="GST invoices filed for you" body="Invoices with your tax breakdown are generated for each shipped order. Filing returns or e-invoicing with the tax portal is not done by DigiTechzo." />
            <Planned icon="messages" title="Order emails and WhatsApp" body="Order emails are prepared (placed, shipped, delivered, refunded) but no email provider is connected, so nothing is delivered to customers yet. WhatsApp is not built." />
            <Planned icon="retry" title="Refunds sent for you" body="Refunds are recorded on the order. You send the money yourself." />
            <Planned icon="account" title="Customer accounts" body="Shoppers check out as guests and use their private order link. Sign-in accounts are not built." />
          </ul>
        </section>
      </div>
    </>
  );
}

function Planned({ title, body, icon }: { title: string; body: string; icon: IconName }) {
  return (
    <li className="rounded-[var(--radius-card)] border-2 border-dashed border-graphite-300 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex h-11 w-11 -rotate-6 items-center justify-center rounded-2xl bg-hue-soft text-hue-ink">
          <Icon name={icon} />
        </span>
        <span className="rounded-full bg-graphite-100 px-2.5 py-1 text-xs font-semibold text-graphite-700">Planned</span>
      </div>
      <span className="mt-3 block text-base font-bold leading-5 text-navy-900">{title}</span>
      <p className="mt-1 text-[0.8125rem] leading-5 text-graphite-600">{body}</p>
    </li>
  );
}
