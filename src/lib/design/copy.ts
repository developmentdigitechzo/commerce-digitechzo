/**
 * Every shopper-facing string the design engine renders itself (not merchant-written text, not pack defaults).
 * One file so a Tamil translation pass only has to replace this object (docs D-15). No i18n library exists yet.
 */
export const SF_COPY = {
  shopAll: "Shop all",
  viewAll: "View all",
  viewProduct: "View product",
  newTag: "New",
  fromPrice: "From",
  products: (n: number) => `${n} ${n === 1 ? "product" : "products"}`,
  colours: (n: number) => `${n} ${n === 1 ? "colour" : "colours"}`,
  sizes: (list: string) => `Sizes ${list}`,
  rankLabel: (n: number) => `Number ${n}`,
  scrollRegion: (name: string) => `${name}, scrolls sideways`,
  trustItems: "Good to know",
  heroSpotlightLabel: "Featured",
  productsOnTheWay: "Products are on their way",
  productsOnTheWayBody: "This store is setting up its first products. Please check back soon.",
  readMore: "Read more",
} as const;
