"use client";

/** Last-resort boundary (the root layout itself failed). Plain markup: no app components, no internals. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "32rem", margin: "0 auto" }}>
        <h1 style={{ fontSize: "1.25rem" }}>Something went wrong</h1>
        <p>
          The page could not be shown.{error.digest ? ` Reference: ${error.digest}.` : ""} Please try again.
        </p>
        <button type="button" onClick={reset} style={{ minHeight: 44, padding: "0 1rem" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
