"use client";

import { Alert, Button } from "@/components/ui";

/** Safe error boundary for the public storefront: a reference id only, never internals. */
export default function StorefrontError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-3 px-4 py-10">
      <Alert tone="danger" title="This page could not be loaded">
        Something failed on our side.{error.digest ? ` Reference: ${error.digest}.` : ""} If you were placing an order,
        look it up with your order number before trying again, so you do not order twice.
      </Alert>
      <div>
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
      </div>
    </div>
  );
}
