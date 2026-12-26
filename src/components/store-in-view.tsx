"use client";

import { createContext, useContext } from "react";

/** The store the merchant is looking at. Provided once by the app shell (src/app/app/nav.tsx). */
const Ctx = createContext<{ id: string; name: string } | null>(null);
export const StoreInViewProvider = Ctx.Provider;
export const useStoreInView = () => useContext(Ctx);
