"use client";

import { Alert, Button } from "@/components/ui";
import { Icon } from "@/components/icons";

/** Safe error boundary: a reference id (digest), never internals. */
export default function PlatformError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-3">
      <Alert tone="danger" title="This page could not be loaded">
        Nothing was changed.{error.digest ? ` Reference: ${error.digest}` : ""}
      </Alert>
      <div>
        <Button variant="secondary" onClick={reset}>
          <Icon name="next" size="sm" />
          Try again
        </Button>
      </div>
    </div>
  );
}
