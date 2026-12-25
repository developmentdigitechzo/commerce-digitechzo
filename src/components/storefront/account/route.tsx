import "server-only";
import Link from "next/link";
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
import type { SearchParams } from "../load";
import { makeHref, ProductGrid, SfButtonLink, type SfContext } from "../parts";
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
  else body = <SignedIn ctx={ctx} buyer={buyer} view={first} arg={second} sp={sp} timezone={store.timezone} country={store.country ?? "IN"} />;

  const chrome = storefrontChrome(ctx);
  return (
    <StorefrontShell ctx={ctx} theme={theme} pages={pages} design={design ? { pack: design.pack, config: design.config } : undefined} headerActions={chrome.headerActions} bottomBar={chrome.bottomBar}>
      {body}
    </StorefrontShell>
  );
}

/* ------------------------------------------------------------ signed out */

function AuthCard({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-md" aria-labelledby="account-title">
      <h1 id="account-title" className="font-sf-display text-3xl text-sf-text">{title}</h1>
      <span className="mt-2 block h-0.5 w-10 bg-sf-accent" aria-hidden="true" />
      {intro && <div className="mt-3 text-sm text-sf-muted">{intro}</div>}
      <div className="mt-6">{children}</div>
      {footer && <div className="mt-6 border-t border-sf-border pt-4 text-sm text-sf-text">{footer}</div>}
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
    <section aria-labelledby={id} className="rounded-sf border border-sf-border bg-sf-bg p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="font-sf-display text-xl text-sf-text">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-sf border border-dashed border-sf-border px-5 py-10 text-center" data-testid="account-empty">
      <p className="font-sf-display text-xl text-sf-text">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm text-sf-muted">{body}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

async function SignedIn({ ctx, buyer, view, arg, sp, timezone, country }: { ctx: SfContext; buyer: BuyerContext; view: string; arg: string; sp: SearchParams; timezone: string | null; country: string }) {
  const db = await getDb();
  // Guest orders placed with this (confirmed) email join the history. Idempotent and bounded.
  if (view === "" || view === "orders") await claimGuestOrders(db, buyer);
  let content: ReactNode;
  if (view === "orders" && arg) content = await OrderDetail({ ctx, buyer, orderNumber: arg, timezone });
  else if (view === "orders") content = await Orders({ ctx, buyer, page: Number.parseInt(one(sp.page), 10) || 1, timezone });
  else if (view === "wishlist") content = await Wishlist({ ctx, buyer });
  else if (view === "addresses") content = await Addresses({ ctx, buyer, arg, saved: one(sp.saved) === "1", country });
  else if (view === "profile") content = await Profile({ ctx, buyer, timezone });
  else content = await Overview({ ctx, buyer, welcome: one(sp.welcome) === "1", timezone });

  return (
    <div className="flex flex-col gap-6" data-testid="account-area">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-sf-muted">Your account</p>
          <h1 className="break-words font-sf-display text-3xl text-sf-text sm:text-4xl" data-testid="account-name">{buyer.name}</h1>
        </div>
      </div>
      <nav aria-label="Account sections" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-2">
          {TABS.map((t) => (
            <li key={t.key}>
              <Link
                href={ctx.href(t.path)}
                aria-current={t.key === view ? "page" : undefined}
                data-testid={`account-tab-${t.key || "overview"}`}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm ${t.key === view ? "on-primary border-sf-primary bg-sf-primary text-sf-on-primary" : "border-sf-border bg-sf-bg text-sf-text hover:bg-sf-surface"}`}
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
    <ul className="divide-y divide-sf-border border-y border-sf-border" data-testid="buyer-orders">
      {rows.map((o) => (
        <li key={o.orderNumber}>
          <Link href={ctx.href(`/account/orders/${o.orderNumber}`)} className="flex min-h-16 items-center justify-between gap-3 py-3 hover:bg-sf-surface" data-testid="buyer-order-row">
            <span className="min-w-0">
              <span className="block font-medium text-sf-text">Order #{o.orderNumber}</span>
              <span className="block text-sm text-sf-muted">{formatDateTime(o.placedAt, timezone)} · {o.itemCount} {o.itemCount === 1 ? "item" : "items"}</span>
              <span className="block text-sm text-sf-text">{ORDER_STATUS[o.status] ?? o.status}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2 tabular-nums text-sf-text">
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
          <Empty title="No orders yet" body="Orders you place while signed in, and guest orders placed with your confirmed email, appear here." action={<SfButtonLink href={ctx.href("/shop")}>Start shopping</SfButtonLink>} />
        ) : (
          <OrderRows ctx={ctx} rows={orders.rows.slice(0, 3)} timezone={timezone} />
        )}
      </Panel>
      <div className="grid gap-6 md:grid-cols-2">
        <Panel id="ov-address" title="Default address" action={<Link href={ctx.href("/account/addresses")} className={inlineLink}>Manage</Link>}>
          {def ? (
            <address className="text-sm not-italic text-sf-text">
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
    return <Empty title="No orders yet" body="Orders you place while signed in, and guest orders placed with your confirmed email, appear here." action={<SfButtonLink href={ctx.href("/shop")}>Start shopping</SfButtonLink>} />;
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

const STEPS = ["placed", "confirmed", "packed", "shipped", "delivered"] as const;

async function OrderDetail({ ctx, buyer, orderNumber, timezone }: { ctx: SfContext; buyer: BuyerContext; orderNumber: string; timezone: string | null }) {
  const detail = await getBuyerOrder(await getDb(), buyer, orderNumber).catch((e) => {
    if (isDomainError(e) && e.code === "not_found") notFound();
    throw e;
  });
  const o = detail.view;
  const a = o.shippingAddress;
  const reached = STEPS.indexOf(o.status as (typeof STEPS)[number]);
  return (
    <div className="flex flex-col gap-6" data-testid="buyer-order">
      <Link href={ctx.href("/account/orders")} className={`${inlineLink} self-start gap-1`}><Icon name="prev" size="sm" /> All orders</Link>
      <Panel id="od-title" title={`Order #${o.orderNumber}`}>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div><dt className="text-sf-muted">Status</dt><dd className="font-medium text-sf-text" data-testid="buyer-order-status">{ORDER_STATUS[o.status] ?? o.status}</dd></div>
          <div><dt className="text-sf-muted">Payment</dt><dd className="font-medium text-sf-text">{o.paymentMethod === "cod" ? "Cash on delivery" : "Online"}: {PAYMENT_STATUS[o.paymentStatus] ?? o.paymentStatus}</dd></div>
          <div><dt className="text-sf-muted">Placed</dt><dd className="font-medium text-sf-text">{formatDateTime(o.placedAt, timezone)}</dd></div>
        </dl>
        {o.status !== "cancelled" && (
          <ol className="mt-5 grid grid-cols-5 gap-1" aria-label="Order progress" data-testid="order-progress">
            {STEPS.map((s, i) => (
              <li key={s} className="flex flex-col gap-1.5" aria-current={i === reached ? "step" : undefined}>
                <span className={`h-1.5 rounded-full ${i <= reached ? "bg-sf-primary" : "bg-sf-border"}`} aria-hidden="true" />
                <span className={`text-[11px] leading-tight sm:text-xs ${i <= reached ? "font-medium text-sf-text" : "text-sf-muted"}`}>
                  {s[0]!.toUpperCase() + s.slice(1)}
                  <span className="sr-only">{i <= reached ? " (done)" : " (not yet)"}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
        {o.timeline.length > 0 && (
          <ol className="mt-5 flex flex-col gap-1 border-t border-sf-border pt-4 text-sm text-sf-text" data-testid="buyer-order-timeline">
            {o.timeline.map((t, i) => (
              <li key={i}>
                <span className="tabular-nums text-sf-muted">{formatDateTime(t.at, timezone)}</span>{" "}
                {t.status ? (ORDER_STATUS[t.status] ?? t.status) : t.paymentStatus ? (PAYMENT_STATUS[t.paymentStatus] ?? t.paymentStatus) : "Updated"}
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
          <div className="flex justify-between"><dt className="text-sf-muted">Shipping</dt><dd className="tabular-nums">{o.shippingMinor === 0 ? "No charge" : formatMinor(o.shippingMinor, o.currency)}</dd></div>
          {o.taxMinor > 0 && <div className="flex justify-between"><dt className="text-sf-muted">{o.taxInclusive ? "Tax (included)" : "Tax"}</dt><dd className="tabular-nums">{formatMinor(o.taxMinor, o.currency)}</dd></div>}
          <div className="flex justify-between border-t border-sf-border pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums" data-testid="buyer-order-total">{formatMinor(o.totalMinor, o.currency)}</dd></div>
        </dl>
        <div className="mt-5"><BuyAgainButton slug={ctx.slug} orderNumber={o.orderNumber} cartHref={ctx.href("/cart")} /></div>
      </Panel>

      <Panel id="od-delivery" title="Delivery">
        <address className="text-sm not-italic text-sf-text">
          {o.contactName}<br />
          {a.line1}{a.line2 ? `, ${a.line2}` : ""}<br />
          {a.city}{a.state ? `, ${a.state}` : ""} {a.postalCode}<br />
          {a.country}
        </address>
      </Panel>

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

async function Wishlist({ ctx, buyer }: { ctx: SfContext; buyer: BuyerContext }) {
  const items = await listWishlistCards(await getDb(), buyer);
  if (items.length === 0) {
    return <Empty title="Your wishlist is empty" body="Tap the heart on a product to save it here. Prices and stock shown are always today's." action={<SfButtonLink href={ctx.href("/shop")}>Browse products</SfButtonLink>} />;
  }
  return (
    <Panel id="wl-title" title="Wishlist">
      <p className="mb-4 text-sm text-sf-muted" data-testid="wishlist-count">{items.length} {items.length === 1 ? "product" : "products"}. Prices and stock are current.</p>
      <ProductGrid items={items} ctx={ctx} />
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
        <Empty title="No saved addresses" body="Save an address to fill in checkout with one tap." />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2" data-testid="buyer-addresses">
          {list.map((a) => (
            <li key={a.id} className="rounded-sf border border-sf-border p-4" data-testid="buyer-address">
              {a.isDefault && <span className="mb-2 inline-block rounded-full border border-sf-border px-2 py-0.5 text-xs font-medium text-sf-text">Default</span>}
              <address className="text-sm not-italic text-sf-text">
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
