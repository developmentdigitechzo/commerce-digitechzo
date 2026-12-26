import Link from "@/components/link";
import type { PublicCategory, PublicProductCard } from "@/server/modules/storefront";
import { SfImage, type SfImageData } from "./parts";
import { ProductArt } from "./product-art";

/** Organic outlines, one per position, so a row of categories never looks stamped out. */
const BLOBS = ["58% 42% 55% 45% / 48% 56% 44% 52%", "44% 56% 48% 52% / 56% 44% 56% 44%", "52% 48% 40% 60% / 44% 52% 48% 56%", "46% 54% 58% 42% / 58% 48% 52% 42%"];

/** The first photographed product of a category lends its photo to the tile. No photo: generated art. */
export function categoryPhoto(slug: string, products: PublicProductCard[]): SfImageData | null {
  return products.find((p) => p.category?.slug === slug && p.image)?.image ?? null;
}

const count = (n: number) => `${n} ${n === 1 ? "product" : "products"}`;

/** Round, tappable category for a sideways rail. */
export function CategoryBlob({ category: c, href, index, photo, active, large }: { category: Pick<PublicCategory, "slug" | "name" | "productCount">; href: string; index: number; photo?: SfImageData | null; active?: boolean; large?: boolean }) {
  return (
    <Link href={href} aria-current={active ? "true" : undefined} className={`group flex w-20 flex-col items-center gap-2 rounded-sf ${large ? "sm:w-40" : "sm:w-28"}`}>
      <span
        className={`relative block size-[4.75rem] overflow-hidden transition-[border-radius,transform] duration-500 ease-spring group-hover:-translate-y-1 group-hover:!rounded-[50%] group-active:scale-90 motion-reduce:transform-none ${large ? "sm:size-36" : "sm:size-24"} ${active ? "ring-[3px] ring-sf-primary ring-offset-[3px] ring-offset-sf-bg" : ""}`}
        style={{ borderRadius: BLOBS[index % BLOBS.length] }}
      >
        {photo ? <SfImage image={{ ...photo, alt: "" }} sizes="6rem" aspect="1 / 1" className="!rounded-none" /> : <ProductArt name={c.name} />}
      </span>
      <span className={`line-clamp-2 break-words text-center text-xs leading-tight text-sf-text group-hover:underline ${large ? "sm:text-base" : "sm:text-sm"} ${active ? "font-bold" : "font-medium"}`}>{c.name}</span>
    </Link>
  );
}

/** Big picture tile: art fills the card, the name sits on a paper label. */
export function CategoryPoster({ category: c, href, photo, showCount = true, tall }: { category: PublicCategory; href: string; photo?: SfImageData | null; showCount?: boolean; tall?: boolean }) {
  return (
    <Link href={href} className={`group relative flex h-full flex-col justify-end overflow-hidden rounded-sf p-2 transition-transform duration-200 ease-spring active:scale-[.97] motion-reduce:transform-none sm:p-3 ${tall ? "min-h-48 sm:min-h-72" : "aspect-[4/3]"}`}>
      <span className="absolute inset-0 transition-transform duration-700 ease-standard group-hover:scale-105 motion-reduce:transform-none">
        {photo ? <SfImage image={{ ...photo, alt: "" }} sizes="(min-width: 768px) 33vw, 50vw" className="!aspect-auto h-full !rounded-none [&>img]:object-cover" /> : <ProductArt name={c.name} />}
      </span>
      <span className="relative flex w-fit max-w-full flex-col rounded-[calc(var(--sf-radius)*.7)] bg-sf-bg px-3 py-2">
        <span className="break-words font-sf-display text-base leading-tight text-sf-text group-hover:underline sm:text-xl">{c.name}</span>
        {showCount && <span className="text-xs text-sf-muted">{count(c.productCount)}</span>}
      </span>
    </Link>
  );
}

export const railClass = "scrollbar-none -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 pt-2 sm:-mx-6 sm:gap-5 sm:px-6";
