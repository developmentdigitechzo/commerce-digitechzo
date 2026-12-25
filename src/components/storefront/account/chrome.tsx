import type { ReactNode } from "react";
import { CartBar } from "../commerce/cart-bar";
import { CartLink } from "../commerce/cart-link";
import type { SfContext } from "../parts";
import { AccountLinks } from "./account-link";
import { StoreBottomBar } from "./bottom-bar";

/** Header buttons (wishlist, account, cart) and the phone bottom bar, shared by every public storefront page. */
export function storefrontChrome(ctx: SfContext): { headerActions: ReactNode; bottomBar: ReactNode; cartBar: ReactNode } {
  return {
    headerActions: (
      <>
        <AccountLinks accountHref={ctx.href("/account")} wishlistHref={ctx.href("/account/wishlist")} />
        <CartLink slug={ctx.slug} href={ctx.href("/cart")} />
      </>
    ),
    bottomBar: <StoreBottomBar slug={ctx.slug} basePath={ctx.basePath} />,
    cartBar: <CartBar slug={ctx.slug} href={ctx.href("/cart")} aboveTabs />,
  };
}
