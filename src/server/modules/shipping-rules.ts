/**
 * Pure delivery rules (no I/O): which zone an address belongs to and what a rate costs for a cart.
 *
 * Zone choice (decision D-S1): of the enabled zones that contain the address, the MOST SPECIFIC one wins
 * (postal-code prefix, then state, then whole country); ties go to the zone created first. Only that
 * zone's rates are offered. No matching zone = the store does not deliver there.
 */
export interface ZoneLike {
  id: string;
  countries: readonly string[];
  states: readonly string[];
  postalPrefixes: readonly string[];
  enabled: boolean;
  createdAt?: Date;
}

export interface Destination {
  country: string;
  stateCode?: string | null;
  postalCode?: string | null;
}

const compactPostal = (v: string | null | undefined) => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** 0 = no match; 1 = country, 2 = state, 3 = postal prefix (the longer the prefix the higher, as 3 + length). */
export function zoneSpecificity(zone: ZoneLike, dest: Destination): number {
  if (!zone.enabled) return 0;
  if (!zone.countries.includes(dest.country.toUpperCase())) return 0;
  let score = 1;
  if (zone.states.length > 0) {
    if (!dest.stateCode || !zone.states.includes(dest.stateCode.toUpperCase())) return 0;
    score = 2;
  }
  if (zone.postalPrefixes.length > 0) {
    const postal = compactPostal(dest.postalCode);
    const hit = zone.postalPrefixes.filter((p) => postal.startsWith(compactPostal(p))).sort((a, b) => b.length - a.length)[0];
    if (!postal || !hit) return 0;
    score = 3 + hit.length;
  }
  return score;
}

/** True when an enabled zone in this country could still match once the shopper gives a state or postal code. */
export function needsMoreAddress(zones: readonly ZoneLike[], dest: Destination): boolean {
  return zones.some((z) => {
    if (!z.enabled || !z.countries.includes(dest.country.toUpperCase())) return false;
    const stateOpen = z.states.length > 0 && !dest.stateCode;
    const stateOk = z.states.length === 0 || stateOpen || z.states.includes(dest.stateCode!.toUpperCase());
    const postal = compactPostal(dest.postalCode);
    // Nothing typed yet, or only the first digits of a code this zone serves.
    const postalOpen = z.postalPrefixes.some((p) => compactPostal(p).length > postal.length && compactPostal(p).startsWith(postal)) && !z.postalPrefixes.some((p) => postal.startsWith(compactPostal(p)));
    const postalOk = z.postalPrefixes.length === 0 || postalOpen || z.postalPrefixes.some((p) => postal.startsWith(compactPostal(p)));
    return (stateOpen || postalOpen) && stateOk && postalOk;
  });
}

export function pickZone<Z extends ZoneLike>(zones: readonly Z[], dest: Destination): Z | null {
  let best: { zone: Z; score: number } | null = null;
  const ordered = [...zones].sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1));
  for (const zone of ordered) {
    const score = zoneSpecificity(zone, dest);
    if (score > 0 && (!best || score > best.score)) best = { zone, score };
  }
  return best?.zone ?? null;
}

export interface RateLike {
  type: string;
  priceMinor: number;
  freeOverMinor: number | null;
  weightTiers: readonly { uptoGrams: number; priceMinor: number }[];
  enabled: boolean;
}

/**
 * Price of a rate for this cart, or null when the rate cannot be offered: disabled, a weight rate when any
 * item has no weight entered (weight is never guessed), or a parcel heavier than the last tier.
 * `goodsMinor` is the goods value after any coupon.
 */
export function ratePrice(rate: RateLike, cart: { goodsMinor: number; weightGrams: number | null }): number | null {
  if (!rate.enabled) return null;
  if (rate.type === "flat") return rate.freeOverMinor !== null && cart.goodsMinor >= rate.freeOverMinor ? 0 : rate.priceMinor;
  if (rate.type === "weight") {
    if (cart.weightGrams === null) return null;
    const tier = [...rate.weightTiers].sort((a, b) => a.uptoGrams - b.uptoGrams).find((t) => cart.weightGrams! <= t.uptoGrams);
    return tier ? tier.priceMinor : null;
  }
  return null;
}
