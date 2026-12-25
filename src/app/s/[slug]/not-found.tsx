import { QuietPage } from "@/components/storefront/views";

/** Deliberately generic: a missing, unpublished-mode or unknown store looks identical and reveals nothing. */
export default function StorefrontNotFound() {
  return <QuietPage scene="search" title="Page not found" body="This page does not exist." />;
}
