"use client";

/**
 * Browser-side cart. A line is a variant id and a quantity and NOTHING else: names, prices and stock
 * always come from the server (quoteCartAction), so a stale or tampered cart can never show or charge a
 * wrong price. Keyed by store slug, so two stores never share a cart. Falls back to memory when
 * storage is blocked (private mode), so the cart still works for the open tab.
 */
import { useMemo, useSyncExternalStore } from "react";

export const MAX_CART_LINES = 30;
export const MAX_CART_QUANTITY = 20;

export interface CartLine {
  variantId: string;
  quantity: number;
}

const EVENT = "dtz-cart-change";
const cartKey = (slug: string) => `dtz-cart:v1:${slug}`;
const checkoutKeyName = (slug: string) => `dtz-checkout-key:v1:${slug}`;
const couponKey = (slug: string) => `dtz-coupon:v1:${slug}`;

const memory = new Map<string, string>();

function readRaw(storage: "local" | "session", key: string): string {
  try {
    const s = storage === "local" ? window.localStorage : window.sessionStorage;
    return s.getItem(key) ?? memory.get(`${storage}:${key}`) ?? "";
  } catch {
    return memory.get(`${storage}:${key}`) ?? "";
  }
}

function writeRaw(storage: "local" | "session", key: string, value: string | null) {
  const mem = `${storage}:${key}`;
  if (value === null) memory.delete(mem);
  else memory.set(mem, value);
  try {
    const s = storage === "local" ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    /* storage blocked: memory copy above is used */
  }
}

/** Defensive parse: anything unexpected is dropped, limits are enforced. */
export function parseCart(raw: string): CartLine[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const out: CartLine[] = [];
    for (const l of data) {
      if (!l || typeof l !== "object") continue;
      const { variantId, quantity } = l as { variantId?: unknown; quantity?: unknown };
      if (typeof variantId !== "string" || variantId.length > 40 || !/^[0-9a-f-]{36}$/i.test(variantId)) continue;
      if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1) continue;
      if (out.some((o) => o.variantId === variantId)) continue;
      out.push({ variantId, quantity: Math.min(quantity, MAX_CART_QUANTITY) });
      if (out.length >= MAX_CART_LINES) break;
    }
    return out;
  } catch {
    return [];
  }
}

function emit() {
  window.dispatchEvent(new Event(EVENT));
}

function save(slug: string, lines: CartLine[]) {
  writeRaw("local", cartKey(slug), lines.length ? JSON.stringify(lines) : null);
  // A changed cart is a new checkout attempt: it gets a new idempotency key.
  writeRaw("session", checkoutKeyName(slug), null);
  emit();
}

export function readCart(slug: string): CartLine[] {
  return parseCart(readRaw("local", cartKey(slug)));
}

export type AddResult = { ok: true; quantity: number; capped: boolean } | { ok: false; message: string };

export function addToCart(slug: string, variantId: string, quantity: number): AddResult {
  const lines = readCart(slug);
  const existing = lines.find((l) => l.variantId === variantId);
  if (!existing && lines.length >= MAX_CART_LINES) return { ok: false, message: `A cart can hold at most ${MAX_CART_LINES} different items.` };
  const wanted = (existing?.quantity ?? 0) + quantity;
  const next = Math.min(wanted, MAX_CART_QUANTITY);
  save(slug, existing ? lines.map((l) => (l.variantId === variantId ? { ...l, quantity: next } : l)) : [...lines, { variantId, quantity: next }]);
  return { ok: true, quantity: next, capped: wanted > MAX_CART_QUANTITY };
}

export function setCartQuantity(slug: string, variantId: string, quantity: number) {
  const q = Math.max(1, Math.min(MAX_CART_QUANTITY, Math.floor(quantity)));
  save(slug, readCart(slug).map((l) => (l.variantId === variantId ? { ...l, quantity: q } : l)));
}

export function removeFromCart(slug: string, variantId: string) {
  save(slug, readCart(slug).filter((l) => l.variantId !== variantId));
}

export function clearCart(slug: string) {
  save(slug, []);
  setCouponCode(slug, null);
}

const COUPON_SHAPE = /^[A-Z0-9_-]{3,32}$/;

/**
 * The coupon code the shopper typed. Only the CODE is kept: whether it is valid and what it is worth is
 * decided by the server on every quote and again when the order is placed.
 */
export function setCouponCode(slug: string, code: string | null) {
  const clean = code ? code.trim().toUpperCase() : "";
  writeRaw("local", couponKey(slug), COUPON_SHAPE.test(clean) ? clean : null);
  writeRaw("session", checkoutKeyName(slug), null);
  emit();
}

export function useCouponCode(slug: string): string | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw("local", couponKey(slug)),
    () => "",
  );
  return COUPON_SHAPE.test(raw) ? raw : null;
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Live cart lines. Server render and first client render are empty, so there is no hydration mismatch. */
export function useCart(slug: string): { lines: CartLine[]; count: number } {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw("local", cartKey(slug)),
    () => "",
  );
  const lines = useMemo(() => parseCart(raw), [raw]);
  return { lines, count: lines.reduce((n, l) => n + l.quantity, 0) };
}

/** One idempotency key per checkout attempt: survives refresh (sessionStorage), reset by any cart change or success. */
export function getCheckoutKey(slug: string): string {
  const existing = readRaw("session", checkoutKeyName(slug));
  if (/^co_[A-Za-z0-9-]{20,60}$/.test(existing)) return existing;
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const key = `co_${id}`;
  writeRaw("session", checkoutKeyName(slug), key);
  return key;
}

/** A fresh idempotency key for one buyer action (for example a return request). */
export function newActionKey(prefix: string): string {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${id}`;
}

export function clearCheckoutKey(slug: string) {
  writeRaw("session", checkoutKeyName(slug), null);
}

const noopSubscribe = () => () => {};
/** False during server render and hydration, true afterwards: lets screens avoid flashing an "empty cart". */
export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}
