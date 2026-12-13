"use client";

import { Button } from "@/components/ui";

/** Safe error boundary: shows a reference id (digest), never internals. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-xl border border-danger-700/30 bg-danger-50 p-6">
      <h1 className="text-lg font-semibold text-danger-700">Something went wrong</h1>
      <p className="mt-2 text-sm text-graphite-700">
        This page could not be loaded. Your data is safe. Try again; if it keeps happening, contact support
        {error.digest ? ` with reference ${error.digest}` : ""}.
      </p>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
