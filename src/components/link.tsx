import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * App-wide link. Prefetch is off unless asked for: every page renders per request, so prefetching each visible link
 * ran ~20 extra server renders per page view, saved nothing on the click, and kept small hosts busy.
 */
export default function Link({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}
