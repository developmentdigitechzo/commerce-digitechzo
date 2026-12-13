"use client";

import { useState } from "react";
import { Button } from "./ui";

/** Displays a newly issued secret exactly once, with a copy control and a ready-to-run test command. */
export function CredentialsPanel({ secret, siteId }: { secret: string; siteId?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [{ origin, now }] = useState(() => ({
    origin: typeof window !== "undefined" ? window.location.origin : "",
    now: new Date(),
  }));
  const curl = `curl -X POST ${origin}/api/v1/events \\
  -H "Authorization: Bearer ${secret}" \\
  -H "Content-Type: application/json" \\
  -d '{"event_id":"test-${now.getTime()}","event_name":"test_event","schema_version":1,"occurred_at":"${now.toISOString()}","data":{}}'`;

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied("Copy failed — select the text manually");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-warning-700/30 bg-warning-50 p-4 text-sm text-warning-700">
        <strong>Copy this server key now.</strong> It is shown only once and must stay on your server — never in browser code.
      </div>
      <div>
        <div className="mb-1 text-xs font-medium uppercase tracking-wide text-graphite-500">Server API key</div>
        <div className="flex items-stretch gap-2">
          <code data-testid="secret" className="min-w-0 flex-1 break-all rounded-lg bg-navy-950 px-3 py-2 font-mono text-xs text-white">
            {secret}
          </code>
          <Button type="button" variant="secondary" onClick={() => copy("Key copied", secret)}>
            Copy
          </Button>
        </div>
      </div>
      {siteId && (
        <div>
          <div className="mb-1 text-xs font-medium uppercase tracking-wide text-graphite-500">Public site ID</div>
          <code className="block break-all rounded-lg bg-graphite-100 px-3 py-2 font-mono text-xs">{siteId}</code>
        </div>
      )}
      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wide text-graphite-500">Send a test event from your server</span>
          <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => copy("Command copied", curl)}>
            Copy command
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg bg-navy-950 p-3 font-mono text-xs leading-relaxed text-graphite-100">{curl}</pre>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-xs text-success-700">
        {copied}
      </p>
    </div>
  );
}
