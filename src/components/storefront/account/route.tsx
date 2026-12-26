import "server-only";
import { SavePendingWish } from "./wishlist-toggle";
import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { formatDateTime } from "@/lib/format";
import { formatMinor } from "@/lib/money";
import { getBuyer } from "@/server/auth/buyer-session";
import { getDb } from "@/server/db/client";
import { emailDeliveryState } from "@/server/email/provider";
import { claimGuestOrders, getBuyerOrder, listBuyerAddresses, listBuyerOrders, listWishlistCards, MAX_ADDRESSES } from "@/server/modules/buyer-account";
import { buyerTokenUsable, getBuyerMarketingConsent, type BuyerContext } from "@/server/modules/buyer-auth";
import { getPublishedHome } from "@/server/modules/home-design";
import { isDomainError } from "@/server/modules/errors";
import { getPublicTheme, listPublicPages } from "@/server/modules/storefront";
import { loadCardQuick, type SearchParams } from "../load";
import { EmptyState, makeHref, monogram, PageTitle, ProductGrid, SfButtonLink, Squiggle, type SfContext } from "../parts";
import { ProductArt } from "../product-art";
import { ShyBag, type SceneKind } from "../scenes";
import { PICKUP_STATUS_TEXT, isPickup } from "@/lib/pickup-words";
import { BuyerReturns } from "../commerce/order-returns";
import { OrderJourney } from "../commerce/journey";
import type { StorefrontTarget } from "../render";
import { StorefrontShell } from "../shell";
import { ClosedView } from "../views";
import { storefrontChrome } from "./chrome";
import {
  accButton,
  accButtonOutline,
  AddressForm,
  AddressRowActions,
  BuyAgainButton,
  CancelRequestForm,
  ConsentForm,
  DeletionForm,
  ForgotForm,
  PasswordForm,
  ProfileForm,
  ResetForm,
  SignInForm,
  SignOutButton,
  SignUpForm,
  VerifyForm,
  type AddressValues,
} from "./forms";
import { RecentlyViewed } from "./recently-viewed";

const one = (v: string | string[] | undefined) => ((Array.isArray(v) ? v[0] : v) ?? "").toString();

const ORDER_STATUS: Record<string, string> = {
  placed: "Placed, waiting for the store to confirm",
  confirmed: "Confirmed by the store",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const PAYMENT_STATUS: Record<string, string> = {
  pay_on_delivery: "Pay on delivery (nothing paid yet)",
  awaiting_payment: "Awaiting payment (not paid yet)",
  paid: "Paid",
  failed: "Payment failed",
  cancelled: "Payment cancelled",
  refunded: "Refund recorded by the store",
};

/** Account pages are personal and some addresses carry one-time tokens: never indexed, never sent as a referrer. */
export function accountMetadata(t: StorefrontTarget): Metadata {
  return { title: { absolute: `Your account · ${t.store.name}` }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

const PUBLIC_VIEWS = new Set(["login", "signup", "forgot", "reset", "verify"]);

export async function AccountRoute({ target, segments, sp }: { target: StorefrontTarget; segments: string[]; sp: SearchParams }) {
  const { store } = target;
  if (store.status !== "active") return <ClosedView />;
  const [first = "", second = "", ...rest] = segments;
  if (rest.length > 0) notFound();
  const known = ["", "login", "signup", "forgot", "reset", "verify", "orders", "addresses", "profile", "wishlist"];
  if (!known.includes(first)) notFound();
  if (second && !["reset", "verify", "orders", "addresses"].includes(first)) notFound();

  const db = await getDb();
  const ctx: SfContext = { storeName: store.name, slug: store.slug ?? "", currency: store.currency ?? "", basePath: target.basePath, href: makeHref(target.basePath) };
  const [theme, pages, buyer, design] = await Promise.all([getPublicTheme(db, store), listPublicPages(db, store), getBuyer(store), getPublishedHome(db, store)]);

  if (!buyer && !PUBLIC_VIEWS.has(first)) {
    const next = `/account${first ? `/${first}` : ""}${second ? `/${second}` : ""}`;
    redirect(ctx.href(`/account/login?next=${encodeURIComponent(next)}`));
  }
  if (buyer && (first === "login" || first === "signup")) redirect(ctx.href("/account"));

  let body: ReactNode;
  if (!buyer) body = await publicView(ctx, target, first, second, sp);
  else if (first === "reset" || first === "verify" || first === "forgot") body = await publicView(ctx, target, first, second, sp);
  else body = <SignedIn ctx={ctx} store={store} buyer={buyer} view={first} arg={second} sp={sp} timezone={store.timezone} country={store.country ?? "IN"} />;

  const chrome = storefrontChrome(ctx);
  return (
    <StorefrontShell ctx={ctx} theme={theme} pages={pages} design={design ? { pack: design.pack, config: design.config } : undefined} headerActions={chrome.headerActions} bottomBar={chrome.bottomBar} cartBar={buyer && (first === "" || first === "wishlist") ? chrome.cartBar : undefined} calm>
      {body}
    </StorefrontShell>
  );
}

/* ------------------------------------------------------------ signed out */

/** Shopper sign-in stage: the bag watches the field being typed in and shuts its eyes for the password (`.auth-stage`, CSS only). */
function AuthCard({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="auth-stage mx-auto grid w-full max-w-4xl overflow-hidden rounded-[calc(var(--sf-radius)*1.6)] bg-sf-surface max-sm:-mx-4 max-sm:-mt-4 max-sm:w-auto max-sm:rounded-none md:grid-cols-[1fr_1.1fr]" aria-labelledby="account-title">
      <div className="relative flex items-center justify-center overflow-hidden bg-[linear-gradient(160deg,color-mix(in_oklab,var(--sf-accent)_18%,var(--sf-surface)),color-mix(in_oklab,var(--sf-accent)_44%,var(--sf-bg)))] px-6 pb-9 pt-5 md:py-12" aria-hidden="true">
        <span className="absolute -left-14 -top-14 size-40 rounded-full bg-[color-mix(in_oklab,var(--sf-primary)_10%,transparent)]" />
        <span className="absolute -bottom-20 -right-10 size-56 rounded-full border-[22px] border-[color-mix(in_oklab,var(--sf-primary)_9%,transparent)]" />
        <ShyBag className="relative h-40 w-48 md:h-auto md:w-full md:max-w-xs" />
      </div>
      <div className="stagger relative z-10 -mt-5 rounded-t-[1.75rem] bg-sf-bg px-5 pb-8 pt-7 md:m-3 md:rounded-[calc(var(--sf-radius)*1.2)] md:p-9">
        <PageTitle id="account-title">{title}</PageTitle>
        {intro && <div className="mt-3 text-sm leading-relaxed text-sf-muted sm:text-base">{intro}</div>}
        <div className="mt-6">{children}</div>
        {footer && <div className="mt-6 border-t-2 border-dashed border-sf-border pt-4 text-sm text-sf-text">{footer}</div>}
      </div>
    </section>
  );
}

const inlineLink = "inline-flex min-h-11 items-center font-medium underline";

async function publicView(ctx: SfContext, target: StorefrontTarget, view: string, arg: string, sp: SearchParams): Promise<ReactNode> {
  const slug = ctx.slug;
  if (view === "login") {
    const reason = one(sp.reason);
    const nextRaw = one(sp.next);
    const next = /^\/[A-Za-z0-9/_-]{0,200}$/.test(nextRaw) && !nextRaw.startsWith("//") ? nextRaw : "/account";
    return (
      <AuthCard
        title="Sign in"
        intro={<>Sign in to your {ctx.storeName} account to see your orders, saved addresses and wishlist.</>}
        footer={
          <>
            New here? <Link href={ctx.href("/account/signup")} className={inlineLink}>Create an account</Link>
            <br />
            No account needed to order: <Link href={ctx.href("/order")} className={inlineLink}>find a guest order</Link>
          </>
        }
      >
        {reason === "password-reset" && <p role="status" className="mb-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text">Your password was changed. Sign in with the new one.</p>}
        {reason === "signed-out" && <p role="status" className="mb-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text">You are signed out.</p>}
        <SignInForm slug={slug} next={next} forgotHref={ctx.href("/account/forgot")} />
      </AuthCard>
    );
  }
  if (view === "signup") {
    const unavailable = emailDeliveryState() === "not_configured";
    return (
      <AuthCard
        title="Create an account"
        intro={<>Track your orders, save addresses and keep a wishlist at {ctx.storeName}. Orders you placed as a guest with the same email appear after you confirm it.</>}
        footer={<>Already have an account? <Link href={ctx.href("/account/login")} className={inlineLink}>Sign in</Link></>}
      >
        {unavailable ? (
          <div className="rounded-sf border border-sf-border bg-sf-surface px-4 py-4 text-sm text-sf-text" data-testid="buyer-signup-unavailable">
            <p className="font-medium">Accounts are not available yet</p>
            <p className="mt-1 text-sf-muted">This store cannot send confirmation emails yet, so new accounts cannot be created. You can still order as a guest and follow the order with its private link.</p>
            <div className="mt-4"><SfButtonLink href={ctx.href("/shop")}>Continue shopping</SfButtonLink></div>
          </div>
        ) : (
          <SignUpForm slug={slug} storeName={ctx.storeName} />
        )}
      </AuthCard>
    );
  }
  if (view === "forgot") {
    return (
      <AuthCard title="Forgot password" intro="Enter the email of your account. If it exists, we email a link to choose a new password." footer={<Link href={ctx.href("/account/login")} className={inlineLink}>Back to sign in</Link>}>
        <ForgotForm slug={slug} />
      </AuthCard>
    );
  }
  // reset / verify: the token in the address is checked (read-only) before any form is shown.
  const purpose = view === "reset" ? "password_reset" : "email_verify";
  const usable = arg ? await buyerTokenUsable(await getDb(), target.store, purpose, arg) : false;
  if (!usable) {
    return (
      <AuthCard title={view === "reset" ? "This reset link cannot be used" : "This confirmation link cannot be used"} intro="It is invalid, was already used, or has expired.">
        <div className="flex flex-wrap gap-3" data-testid="buyer-token-dead">
          <Link href={ctx.href(view === "reset" ? "/account/forgot" : "/account/signup")} className={accButton}>{view === "reset" ? "Request a new link" : "Sign up again"}</Link>
          <Link href={ctx.href("/account/login")} className={accButtonOutline}>Sign in</Link>
        </div>
      </AuthCard>
    );
  }
  return view === "reset" ? (
    <AuthCard title="Choose a new password" intro="After saving, every device signed in to this account is signed out.">
      <ResetForm slug={slug} token={arg} />
    </AuthCard>
  ) : (
    <AuthCard title="Confirm your email" intro={<>Enter your password to confirm this email address and finish creating your {ctx.storeName} account.</>}>
      <VerifyForm slug={slug} token={arg} />
    </AuthCard>
  );
}

/* ------------------------------------------------------------- signed in */

const TABS: { key: string; label: string; icon: IconName; path: string }[] = [
  { key: "", label: "Overview", icon: "account", path: "/account" },
  { key: "orders", label: "Orders", icon: "orders", path: "/account/orders" },
  { key: "wishlist", label: "Wishlist", icon: "wishlist", path: "/account/wishlist" },
  { key: "addresses", label: "Addresses", icon: "address", path: "/account/addresses" },
  { key: "profile", label: "Profile", icon: "settings", path: "/account/profile" },
];

function Panel({ title, children, id, action }: { title: string; children: ReactNode; id: string; action?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-[calc(var(--sf-radius)*1.2)] border border-sf-border bg-sf-bg p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="font-sf-display text-xl text-sf-text">{title}<Squiggle className="h-2 w-14" /></h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ title, body, action, scene }: { title: string; body: string; action?: ReactNode; scene: SceneKind }) {
  return <EmptyState as="p" testId="account-empty" scene={scene} title={title} body={body} action={action} />;
}

async function SignedIn({ ctx, store, buyer, view, arg, sp, timezone, country }: { ctx: SfContext; store: StorefrontTarget["store"]; buyer: BuyerContext; view: string; arg: string; sp: SearchParams; timezone: string | null; country: string }) {
  const db = await getDb();
  // Guest orders placed with this (confirmed) email join the history. Idempotent and bounded.
  if (view === "" || view === "orders") await claimGuestOrders(db, buyer);
  let content: ReactNode;
  if (view === "orders" && arg) content = await OrderDetail({ ctx, buyer, orderNumber: arg, timezone });
  else if (view === "orders") content = await Orders({ ctx, buyer, page: Number.parseInt(one(sp.page), 10) || 1, timezone });
  else if (view === "wishlist") content = await Wishlist({ ctx, buyer, store });
  else if (view === "addresses") content = await Addresses({ ctx, buyer, arg, saved: one(sp.saved) === "1", country });
  else if (view === "profile") content = await Profile({ ctx, buyer, timezone });
  else content = await Overview({ ctx, buyer, welcome: one(sp.welcome) === "1", timezone });

  return (
    <div className="flex flex-col gap-6" data-testid="account-area">
      <SavePendingWish slug={ctx.slug} />
      <div className="relative -mx-4 -mt-4 flex items-center gap-4 overflow-hidden bg-[linear-gradient(120deg,var(--sf-surface),color-mix(in_oklab,var(--sf-accent)_34%,var(--sf-bg)))] px-4 py-6 sm:mx-0 sm:mt-0 sm:rounded-[calc(var(--sf-radius)*1.5)] sm:px-8 sm:py-8">
        <span aria-hidden="true" className="relative size-16 shrink-0 animate-pop overflow-hidden rounded-[58%_42%_55%_45%/48%_56%_44%_52%] sm:size-20">
          <ProductArt name={buyer.name} className="absolute inset-0 h-full w-full" />
          <span className="absolute inset-0 m-auto flex size-10 items-center justify-center rounded-full bg-sf-bg text-sm font-bold sm:size-12">{monogram(buyer.name)}</span>
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-sf-accent-text">Your account</p>
          <h1 className="break-words font-sf-display text-3xl leading-tight text-sf-text sm:text-4xl" data-testid="account-name">{buyer.name}</h1>
        </div>
      </div>
      <nav aria-label="Account sections" className="scrollbar-none -mx-4 overflow-x-auto px-4 py-1 sm:mx-0 sm:px-0">
        <ul className="flex gap-2">
          {TABS.map((t) => (
            <li key={t.key}>
              <Link
                href={ctx.href(t.path)}
                aria-current={t.key === view ? "page" : undefined}
                data-testid={`account-tab-${t.key || "overview"}`}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-transform duration-200 ease-spring active:scale-90 ${t.key === view ? "on-primary animate-pop bg-sf-primary text-sf-on-primary" : "bg-sf-surface text-sf-text"}`}
              >
                <Icon name={t.icon} size="sm" /> {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {content}
    </div>
  );
}

function OrderRows({ ctx, rows, timezone }: { ctx: SfContext; rows: Awaited<ReturnType<typeof listBuyerOrders>>["rows"]; timezone: string | null }) {
  return (
    <ul className="stagger flex flex-col gap-2" data-testid="buyer-orders">
      {rows.map((o) => (
        <li key={o.orderNumber}>
          <Link href={ctx.href(`/account/orders/${o.orderNumber}`)} className="group flex min-h-16 items-center justify-between gap-3 rounded-sf bg-sf-surface p-3 transition-transform duration-200 ease-spring active:scale-[.98]" data-testid="buyer-order-row">
            <span aria-hidden="true" className="inline-flex size-11 shrink-0 items-center justify-center rounded-[38%] bg-[color-mix(in_oklab,var(--sf-accent)_42%,var(--sf-bg))] transition-transform duration-300 ease-spring group-hover:-rotate-6"><Icon name={o.status === "delivered" ? "home" : o.status === "shipped" ? "shipping" : o.status === "cancelled" ? "close" : "products"} size="md" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-sf-text">Order #{o.orderNumber}</span>
              <span className="block text-sm text-sf-muted">{formatDateTime(o.placedAt, timezone)} · {o.itemCount} {o.itemCount === 1 ? "item" : "items"}</span>
              <span className="block text-sm text-sf-text">{(isPickup(o) ? PICKUP_STATUS_TEXT[o.status] : undefined) ?? ORDER_STATUS[o.status] ?? o.status}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 font-bold tabular-nums text-sf-text">
              {formatMinor(o.totalMinor, o.currency)} <Icon name="next" size="sm" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function Overview({ ctx, buyer, welcome, timezone }: { ctx: SfContext; buyer: BuyerContext; welcome: boolean; timezone: string | null }) {
  const db = await getDb();
  const [orders, addresses] = await Promise.all([listBuyerOrders(db, buyer, 1), listBuyerAddresses(db, buyer)]);
  const def = addresses.find((a) => a.isDefault);
  return (
    <div className="flex flex-col gap-6">
      {welcome && <p role="status" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="account-welcome">Your email is confirmed and you are signed in.</p>}
      {buyer.deletionRequestedAt && (
        <p role="status" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text">
          You asked the store to delete this account on {formatDateTime(buyer.deletionRequestedAt, timezone)}. It keeps working until the store handles the request.
        </p>
      )}
      <Panel id="ov-orders" title="Recent orders" action={orders.total > 0 ? <Link href={ctx.href("/account/orders")} className={inlineLink}>All orders ({orders.total})</Link> : undefined}>
        {orders.rows.length === 0 ? (
          <Empty scene="orders" title="No orders yet" body="Orders you place while signed in, and guest orders placed with your confirmed email, appear here." action={<SfButtonLink href={ctx.href("/shop")}>Start shopping</SfButtonLink>} />
        ) : (
          <OrderRows ctx={ctx} rows={orders.rows.slice(0, 3)} timezone={timezone} />
        )}
      </Panel>
      <div className="grid gap-6 md:grid-cols-2">
        <Panel id="ov-address" title="Default address" action={<Link href={ctx.href("/account/addresses")} className={inlineLink}>Manage</Link>}>
          {def ? (
            <address className="min-w-0 text-sm not-italic text-sf-text [overflow-wrap:anywhere]">
              {def.recipientName}<br />
              {def.line1}{def.line2 ? `, ${def.line2}` : ""}<br />
              {def.city}{def.state ? `, ${def.state}` : ""} {def.postalCode}<br />
              {def.country}
            </address>
          ) : (
            <p className="text-sm text-sf-muted">No saved address yet. Add one to fill checkout faster.</p>
          )}
        </Panel>
        <Panel id="ov-profile" title="Signed in as">
          <p className="break-all text-sm text-sf-text">{buyer.email}</p>
          <div className="mt-4"><SignOutButton slug={ctx.slug} /></div>
        </Panel>
      </div>
      <RecentlyViewed slug={ctx.slug} basePath={ctx.basePath} />
    </div>
  );
}

async function Orders({ ctx, buyer, page, timezone }: { ctx: SfContext; buyer: BuyerContext; page: number; timezone: string | null }) {
  const r = await listBuyerOrders(await getDb(), buyer, page);
  if (r.total === 0) {
    return <Empty scene="orders" title="No orders yet" body="Orders you place while signed in, and guest orders placed with your confirmed email, appear here." action={<SfButtonLink href={ctx.href("/shop")}>Start shopping</SfButtonLink>} />;
  }
  return (
    <Panel id="orders-title" title="Your orders">
      <p className="mb-3 text-sm text-sf-muted" data-testid="buyer-orders-count">{r.total} {r.total === 1 ? "order" : "orders"}</p>
      <OrderRows ctx={ctx} rows={r.rows} timezone={timezone} />
      {r.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3">
          {r.page > 1 ? <Link rel="prev" href={ctx.href(`/account/orders?page=${r.page - 1}`)} className={inlineLink}>Previous</Link> : <span />}
          <span className="text-sm text-sf-muted">Page {r.page} of {r.totalPages}</span>
          {r.page < r.totalPages ? <Link rel="next" href={ctx.href(`/account/orders?page=${r.page + 1}`)} className={inlineLink}>Next</Link> : <span />}
        </nav>
      )}
    </Panel>
  );
}

async function OrderDetail({ ctx, buyer, orderNumber, timezone }: { ctx: SfContext; buyer: BuyerContext; orderNumber: string; timezone: string | null }) {
  const detail = await getBuyerOrder(await getDb(), buyer, orderNumber).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const o = detail.view;
  const a = o.shippingAddress;
  const pickup = o.shippingMethod?.kind === "pickup";
  const statusText = pickup ? { ...ORDER_STATUS, ...PICKUP_STATUS_TEXT } : ORDER_STATUS;
  return (
    <div className="flex flex-col gap-6" data-testid="buyer-order">
      <Link href={ctx.href("/account/orders")} className={`${inlineLink} self-start gap-1`}><Icon name="prev" size="sm" /> All orders</Link>
      <Panel id="od-title" title={`Order #${o.orderNumber}`}>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div><dt className="text-sf-muted">Status</dt><dd className="font-medium text-sf-text" data-testid="buyer-order-status">{statusText[o.status] ?? o.status}</dd></div>
          <div><dt className="text-sf-muted">Payment</dt><dd className="font-medium text-sf-text">{o.paymentMethod === "cod" ? (pickup ? "Pay at the store" : "Cash on delivery") : "Online"}: {(pickup && o.paymentStatus === "pay_on_delivery" ? "nothing paid yet" : undefined) ?? PAYMENT_STATUS[o.paymentStatus] ?? o.paymentStatus}</dd></div>
          <div><dt className="text-sf-muted">Placed</dt><dd className="font-medium text-sf-text">{formatDateTime(o.placedAt, timezone)}</dd></div>
        </dl>
        {o.status !== "cancelled" && (
          <div className="mt-6 rounded-sf bg-sf-surface px-1 pb-4 pt-3 sm:px-4"><OrderJourney status={o.status} testId="order-progress" pickup={pickup} /></div>
        )}
        {o.timeline.length > 0 && (
          <ol className="mt-5 flex flex-col gap-1 border-t border-sf-border pt-4 text-sm text-sf-text" data-testid="buyer-order-timeline">
            {o.timeline.map((t, i) => (
              <li key={i}>
                <span className="tabular-nums text-sf-muted">{formatDateTime(t.at, timezone)}</span>{" "}
                {t.status ? (statusText[t.status] ?? t.status) : t.paymentStatus ? (PAYMENT_STATUS[t.paymentStatus] ?? t.paymentStatus) : "Updated"}
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel id="od-items" title="Items">
        <ul className="divide-y divide-sf-border border-y border-sf-border">
          {o.items.map((i, idx) => (
            <li key={idx} className="flex justify-between gap-4 py-3 text-sm text-sf-text">
              <span className="min-w-0 break-words">{i.productName}{i.variantTitle && i.variantTitle.toLowerCase() !== "default" ? ` (${i.variantTitle})` : ""} × {i.quantity}</span>
              <span className="shrink-0 tabular-nums">{formatMinor(i.lineTotalMinor, o.currency)}</span>
            </li>
          ))}
        </ul>
        <dl className="ml-auto mt-4 flex max-w-xs flex-col gap-2 text-sm text-sf-text">
          <div className="flex justify-between"><dt className="text-sf-muted">Subtotal</dt><dd className="tabular-nums">{formatMinor(o.subtotalMinor, o.currency)}</dd></div>
          {o.discountMinor > 0 && <div className="flex justify-between" data-testid="buyer-order-discount"><dt className="text-sf-muted">{o.discountCode ? `Discount (${o.discountCode})` : "Discount"}</dt><dd className="tabular-nums">− {formatMinor(o.discountMinor, o.currency)}</dd></div>}
          <div className="flex justify-between"><dt className="text-sf-muted">Shipping</dt><dd className="tabular-nums">{o.shippingMinor - o.codFeeMinor === 0 ? "No charge" : formatMinor(o.shippingMinor - o.codFeeMinor, o.currency)}</dd></div>
          {o.codFeeMinor > 0 && <div className="flex justify-between"><dt className="text-sf-muted">Cash on delivery fee</dt><dd className="tabular-nums">{formatMinor(o.codFeeMinor, o.currency)}</dd></div>}
          {o.refundedMinor > 0 && <div className="flex justify-between"><dt className="text-sf-muted">Refund recorded by the store</dt><dd className="tabular-nums">{formatMinor(o.refundedMinor, o.currency)}</dd></div>}
          {o.taxMinor > 0 && <div className="flex justify-between"><dt className="text-sf-muted">{o.taxInclusive ? "Tax (included)" : "Tax"}</dt><dd className="tabular-nums">{formatMinor(o.taxMinor, o.currency)}</dd></div>}
          <div className="flex justify-between border-t border-sf-border pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums" data-testid="buyer-order-total">{formatMinor(o.totalMinor, o.currency)}</dd></div>
        </dl>
        <div className="mt-5"><BuyAgainButton slug={ctx.slug} orderNumber={o.orderNumber} cartHref={ctx.href("/cart")} /></div>
      </Panel>

      <Panel id="od-delivery" title={pickup ? "Pickup" : "Delivery"}>
        {pickup ? (
          <p className="whitespace-pre-line text-sm text-sf-text [overflow-wrap:anywhere]">{`You collect this order from ${ctx.storeName}.`}{o.shippingMethod?.etaText ? `\n${o.shippingMethod.etaText}` : ""}</p>
        ) : (
        <address className="min-w-0 text-sm not-italic text-sf-text [overflow-wrap:anywhere]">
          {o.contactName}<br />
          {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
          {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
          {a.country}
        </address>
        )}
        {o.tracking && (
          <div className="mt-4 rounded-sf bg-sf-surface px-4 py-3 text-sm text-sf-text [overflow-wrap:anywhere]" data-testid="buyer-order-tracking">
            <p className="font-medium">Tracking</p>
            <p>{[o.tracking.carrier, o.tracking.number].filter(Boolean).join(" · ") || "The store added a tracking link."}</p>
            {o.tracking.url && <a href={o.tracking.url} target="_blank" rel="noopener noreferrer nofollow" className={inlineLink}>Track this parcel on the carrier&apos;s site</a>}
          </div>
        )}
      </Panel>

      <BuyerReturns
        slug={ctx.slug}
        accountOrder={o.orderNumber}
        timezone={timezone}
        order={{
          currency: o.currency,
          returns: o.returns.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
          returnPolicy: { ...o.returnPolicy, until: o.returnPolicy.until?.toISOString() ?? null },
        }}
      />

      {o.status === "delivered" && detail.products.some((p) => p.slug) && (
        <Panel id="od-review" title="Review what you bought">
          <ul className="flex flex-col gap-1">
            {detail.products.filter((p) => p.slug).map((p) => (
              <li key={p.productId}>
                <Link href={ctx.href(`/products/${p.slug}#reviews`)} className={inlineLink} data-testid="review-link">Review {p.name}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {detail.cancelRequestedAt ? (
        <p role="status" className="rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="cancel-requested">
          You asked the store to cancel this order on {formatDateTime(detail.cancelRequestedAt, timezone)}. {o.status === "cancelled" ? "The order is cancelled." : "It is not cancelled until the store confirms."}
        </p>
      ) : detail.canRequestCancel ? (
        <CancelRequestForm slug={ctx.slug} orderNumber={o.orderNumber} />
      ) : null}
    </div>
  );
}

async function Wishlist({ ctx, buyer, store }: { ctx: SfContext; buyer: BuyerContext; store: StorefrontTarget["store"] }) {
  const items = await listWishlistCards(await getDb(), buyer);
  const quick = await loadCardQuick(store, items.map((i) => i.slug));
  if (items.length === 0) {
    return <Empty scene="wishlist" title="Your wishlist is empty" body="Tap the heart on a product to save it here. Prices and stock shown are always today's." action={<SfButtonLink href={ctx.href("/shop")}>Browse products</SfButtonLink>} />;
  }
  return (
    <Panel id="wl-title" title="Wishlist">
      <p className="mb-4 text-sm text-sf-muted" data-testid="wishlist-count">{items.length} {items.length === 1 ? "product" : "products"}. Prices and stock are current.</p>
      <ProductGrid items={items} ctx={{ ...ctx, quick }} />
    </Panel>
  );
}

async function Addresses({ ctx, buyer, arg, saved, country }: { ctx: SfContext; buyer: BuyerContext; arg: string; saved: boolean; country: string }) {
  const list = await listBuyerAddresses(await getDb(), buyer);
  const back = ctx.href("/account/addresses");
  if (arg) {
    const editing = arg === "new" ? null : list.find((a) => a.id === arg);
    if (arg !== "new" && !editing) notFound();
    if (!editing && list.length >= MAX_ADDRESSES) redirect(back);
    const values: AddressValues = editing
      ? { id: editing.id, recipientName: editing.recipientName, phone: editing.phone ?? "", line1: editing.line1, line2: editing.line2 ?? "", city: editing.city, state: editing.state ?? "", postalCode: editing.postalCode, country: editing.country, isDefault: editing.isDefault }
      : { recipientName: buyer.name, phone: buyer.phone ?? "", line1: "", line2: "", city: "", state: "", postalCode: "", country, isDefault: list.length === 0 };
    return (
      <Panel id="addr-form" title={editing ? "Edit address" : "Add an address"}>
        <AddressForm slug={ctx.slug} address={values} cancelHref={back} />
      </Panel>
    );
  }
  const full = list.length >= MAX_ADDRESSES;
  return (
    <Panel
      id="addr-title"
      title="Saved addresses"
      action={full ? <span className="text-sm text-sf-muted">Limit of {MAX_ADDRESSES} reached</span> : <Link href={ctx.href("/account/addresses/new")} className={accButtonOutline} data-testid="add-address">Add address</Link>}
    >
      {saved && <p role="status" className="mb-4 rounded-sf border border-sf-border bg-sf-surface px-4 py-3 text-sm text-sf-text" data-testid="address-saved">Address saved.</p>}
      {list.length === 0 ? (
        <Empty scene="address" title="No saved addresses" body="Save an address to fill in checkout with one tap." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2" data-testid="buyer-addresses">
          {list.map((a) => (
            <li key={a.id} className={`min-w-0 rounded-sf border-2 p-4 ${a.isDefault ? "border-sf-primary bg-sf-surface" : "border-sf-border"}`} data-testid="buyer-address">
              {a.isDefault && <span className="mb-2 inline-block rounded-full bg-sf-primary px-2.5 py-0.5 text-xs font-semibold text-sf-on-primary">Default</span>}
              <address className="min-w-0 text-sm not-italic text-sf-text [overflow-wrap:anywhere]">
                {a.recipientName}{a.phone ? ` · ${a.phone}` : ""}<br />
                {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
                {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
                {a.country}
              </address>
              <div className="mt-2"><AddressRowActions slug={ctx.slug} addressId={a.id} isDefault={a.isDefault} editHref={ctx.href(`/account/addresses/${a.id}`)} /></div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

async function Profile({ ctx, buyer, timezone }: { ctx: SfContext; buyer: BuyerContext; timezone: string | null }) {
  const consent = await getBuyerMarketingConsent(await getDb(), buyer);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Panel id="pf-details" title="Your details">
        <ProfileForm slug={ctx.slug} name={buyer.name} phone={buyer.phone ?? ""} email={buyer.email} />
      </Panel>
      <Panel id="pf-password" title="Password">
        <PasswordForm slug={ctx.slug} />
      </Panel>
      <Panel id="pf-consent" title="Email preferences">
        <ConsentForm slug={ctx.slug} on={consent} storeName={ctx.storeName} />
      </Panel>
      <Panel id="pf-delete" title="Delete my account">
        <p className="mb-4 text-sm text-sf-muted">
          {buyer.deletionRequestedAt
            ? `You asked for deletion on ${formatDateTime(buyer.deletionRequestedAt, timezone)}. The store handles the request; nothing is deleted automatically.`
            : "This sends a request to the store. Nothing is deleted automatically, and the store keeps order records it is required to keep. Your account keeps working until the store handles the request."}
        </p>
        <DeletionForm slug={ctx.slug} requested={Boolean(buyer.deletionRequestedAt)} />
      </Panel>
      <div className="md:col-span-2"><SignOutButton slug={ctx.slug} /></div>
    </div>
  );
}
