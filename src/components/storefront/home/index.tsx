import type { HomeConfig, DesignPack } from "@/lib/design/types";
import { sectionVisibility } from "@/lib/design/compose";
import { sectionGapClass } from "@/lib/design/registry";
import { SF_COPY } from "@/lib/design/copy";
import { summarize, type HomeData } from "@/server/modules/home-data";
import type { SfContext } from "../parts";
import { BestSellersSection, CategoryNavSection, CollectionSection, FeaturedSection, HeroSection, NewArrivalsSection, PromoSection, StorySection, TrustSection } from "./sections";
import { cx, type R } from "./common";

/**
 * Homepage rendered from a design config, entirely server side from real data.
 * A section whose data is missing renders nothing (sectionVisibility is the single rule used by the editor too).
 * With no products at all the store shows one honest "on their way" block under the hero.
 */
export function DesignedHome({ ctx, pack, config, data, storeName }: { ctx: SfContext; pack: DesignPack; config: HomeConfig; data: HomeData; storeName: string }) {
  const r: R = { ctx, pack, data, storeName };
  const summary = summarize(data);
  const visible = config.sections.filter((s) => sectionVisibility(s, summary).show);
  const empty = data.latest.length === 0;
  return (
    <div className={cx("flex flex-col", sectionGapClass(pack))} data-testid="designed-home" data-pack={pack.id} data-palette={config.paletteId}>
      {visible.map((s) => {
        switch (s.key) {
          case "hero":
            return <HeroSection key={s.key} s={s} r={r} />;
          case "category_nav":
            return <CategoryNavSection key={s.key} s={s} r={r} />;
          case "featured_products":
            return <FeaturedSection key={s.key} s={s} r={r} />;
          case "collection_grid":
            return <CollectionSection key={s.key} s={s} r={r} />;
          case "new_arrivals":
            return <NewArrivalsSection key={s.key} s={s} r={r} />;
          case "best_sellers":
            return <BestSellersSection key={s.key} s={s} r={r} />;
          case "promo_banner":
            return <PromoSection key={s.key} s={s} r={r} />;
          case "brand_story":
            return <StorySection key={s.key} s={s} r={r} />;
          case "trust":
            return <TrustSection key={s.key} s={s} r={r} />;
        }
      })}
      {empty && (
        <section className="rounded-sf border border-dashed border-sf-border px-6 py-14 text-center" data-testid="storefront-empty">
          <h2 className="font-sf-display text-2xl text-sf-text">{SF_COPY.productsOnTheWay}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-sf-muted">{SF_COPY.productsOnTheWayBody}</p>
        </section>
      )}
    </div>
  );
}
