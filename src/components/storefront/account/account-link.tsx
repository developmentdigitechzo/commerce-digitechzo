import Link from "@/components/link";
import { Icon } from "@/components/icons";

/** Header links to the wishlist and the account (desktop; phones use the bottom bar, but the links stay reachable). */
export function AccountLinks({ accountHref, wishlistHref }: { accountHref: string; wishlistHref: string }) {
  const cls = "hidden h-11 w-11 items-center justify-center rounded-full text-sf-text hover:bg-sf-surface md:inline-flex";
  return (
    <>
      <Link href={wishlistHref} aria-label="Wishlist" data-testid="header-wishlist" className={cls}>
        <Icon name="wishlist" size="md" />
      </Link>
      <Link href={accountHref} aria-label="Account" data-testid="header-account" className={cls}>
        <Icon name="account" size="md" />
      </Link>
    </>
  );
}
