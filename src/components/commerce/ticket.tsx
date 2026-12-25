"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";
import css from "./commerce.module.css";

/** Coupon with a tear line. Left: the offer. Right: what the shopper types and the conditions. */
export function Ticket({ offer, off, children, className }: { offer: ReactNode; off?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className="drop-shadow-[0_3px_8px_rgb(11_27_51/0.12)]">
      <div className={cx(css.ticket, css.shine, "flex min-h-32 [--tear:7.25rem] sm:[--tear:8.5rem]", className)}>
        <div className={cx("flex w-[7.25rem] shrink-0 flex-col items-center justify-center px-2 text-center sm:w-[8.5rem]", off ? "bg-graphite-200 text-graphite-700" : "bg-hue-ink text-white")}>{offer}</div>
        <div className="relative min-w-0 flex-1 bg-white py-3.5 pl-5 pr-4">
          <span aria-hidden="true" className={cx(css.tear, "absolute -left-0.5 bottom-3 top-3 w-1")} />
          {children}
        </div>
      </div>
    </div>
  );
}

/** Reads the surrounding form as the merchant types. Nothing is sent or saved. */
function useFormText(names: string[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const list = names.join(",");
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const fd = new FormData(form);
      setV(Object.fromEntries(list.split(",").map((n) => [n, String(fd.get(n) ?? "").trim()])));
    };
    const later = () => setTimeout(read, 0);
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    form.addEventListener("reset", later);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
      form.removeEventListener("reset", later);
    };
  }, [list]);
  return { ref, v };
}

/** The coupon being typed, drawn as the shopper's ticket. */
export function TicketPreview({ currency }: { currency: string }) {
  const { ref, v } = useFormText(["code", "type", "value", "minOrder"]);
  const value = v.value || "?";
  const offer = v.type === "fixed" ? `${currency} ${value}` : `${value}%`;
  return (
    <div ref={ref} aria-hidden="true" data-testid="ticket-preview">
      <Ticket
        offer={
          <>
            <span key={offer} className={cx(css.bump, "max-w-full break-all font-extrabold leading-tight tracking-tight", offer.length > 6 ? "text-lg" : "text-3xl")}>{offer}</span>
            <span className="text-xs font-bold uppercase tracking-widest">off</span>
          </>
        }
      >
        <p className="text-xs font-medium text-graphite-600">Preview</p>
        <p className="mt-1 break-all font-mono text-lg font-bold uppercase text-navy-900">{v.code || "YOURCODE"}</p>
        <p className="mt-1 text-xs text-graphite-700">{v.minOrder ? `Orders from ${currency} ${v.minOrder}` : "No minimum order"}</p>
      </Ticket>
    </div>
  );
}

/** Name, price and status of the product being typed, as they will sit on the shelf. */
export function ShelfPreview({ currency, picture }: { currency: string; picture: (name: string) => ReactNode }) {
  const { ref, v } = useFormText(["name", "price", "status"]);
  const name = v.name || "Your product";
  return (
    <div ref={ref} aria-hidden="true" className="overflow-hidden rounded-[var(--radius-card)] bg-white shadow-e2">
      <div key={name[0]} className="animate-pop overflow-hidden">{picture(name)}</div>
      <div className="p-4">
        <p className="line-clamp-2 break-words text-sm font-semibold text-navy-900">{name}</p>
        <p key={v.price} className={cx(css.bump, "mt-1 text-2xl font-extrabold tracking-tight text-navy-900")}>{v.price ? `${currency} ${v.price}` : `${currency} 0.00`}</p>
        <p className="mt-1 text-xs text-graphite-700">{v.status === "active" ? "Will be active when you save" : v.status === "archived" ? "Archived" : "Saved as a draft: hidden from shoppers"}</p>
      </div>
    </div>
  );
}
