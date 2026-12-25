import { about } from "./about";
import { ai } from "./ai";
import { connectStore } from "./connect-store";
import { contact } from "./contact";
import { createStore } from "./create-store";
import { developers } from "./developers";
import { features } from "./features";
import { industries } from "./industries";
import { industriesApparel } from "./industries-apparel";
import { legalPrivacy, legalTerms } from "./legal";
import { operations } from "./operations";
import { roadmap } from "./roadmap";
import { security } from "./security";
import type { MarketingPageContent } from "./types";

/** Every marketing page built from a content module. Used by the sitemap and the content tests. */
export const MARKETING_PAGES: MarketingPageContent[] = [
  features,
  createStore,
  connectStore,
  ai,
  industries,
  industriesApparel,
  operations,
  developers,
  security,
  about,
  contact,
  roadmap,
  legalPrivacy,
  legalTerms,
];

export { about, ai, connectStore, contact, createStore, developers, features, industries, industriesApparel, legalPrivacy, legalTerms, operations, roadmap, security };
