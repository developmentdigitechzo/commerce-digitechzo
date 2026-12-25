"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { hueClass, pageLook } from "@/lib/page-look";
import { Scene } from "./art";

/** Coloured page header: the hue and moving scene come from the area the page belongs to. */
export function PageBand({ children }: { children: ReactNode }) {
  const look = pageLook(usePathname());
  return (
    <header className={`${hueClass[look.hue]} relative mb-6 overflow-hidden rounded-[var(--radius-card)] bg-hue-soft px-5 py-5 sm:mb-8 sm:px-7 sm:py-6`}>
      <span aria-hidden="true" className="absolute -right-10 -top-16 h-48 w-48 rounded-full bg-hue opacity-20 sm:h-64 sm:w-64" />
      <Scene key={look.scene} name={look.scene} className="pointer-events-none absolute right-1 top-1 h-20 animate-pop sm:bottom-0 sm:right-5 sm:top-auto sm:h-32" />
      <div className="relative">{children}</div>
    </header>
  );
}

/** The scene of the current admin area (empty states). */
export function PageScene({ className }: { className?: string }) {
  const look = pageLook(usePathname());
  return <Scene name={look.scene} className={`${hueClass[look.hue]} ${className ?? ""}`} />;
}
