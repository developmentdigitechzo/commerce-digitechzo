"use client";

import { useState, useSyncExternalStore } from "react";
import { Button, Alert } from "./ui";
import { Icon } from "./icons";

const subscribe = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => "";

/**
 * Displays a newly issued secret exactly once, with a copy control and a ready-to-run test command.
 * `baseUrl` is the server-provided public URL (APP_URL); the browser origin is the fallback so the
 * command never contains an empty host.
 */
export function CredentialsPanel({ secret, siteId, baseUrl }: { secret: string; siteId?: string; baseUrl?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const windowOrigin = useSyncExternalStore(subscribe, browserOrigin, serverOrigin);
  const origin = (baseUrl?.trim() || windowOrigin).replace(/\/+$/, "");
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
      setCopied("Copy failed. Select the text manually.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert tone="warning" title="Copy this server key now">
        Shown once. Keep it on your server, never in browser code.
      </Alert>
      <div>
        <div className="mb-1 text-xs font-medium text-graphite-500">Server API key</div>
        <div className="flex items-stretch gap-2">
          <code data-testid="secret" className="min-w-0 flex-1 break-all rounded-md bg-navy-950 px-3 py-2 font-mono text-xs text-white">
            {secret}
          </code>
          <Button type="button" variant="secondary" onClick={() => copy("Key copied", secret)}>
            <Icon name="copy" size="sm" />
            Copy
          </Button>
        </div>
      </div>
      {siteId && (
        <div>
          <div className="mb-1 text-xs font-medium text-graphite-500">Public site ID</div>
          <code className="block break-all rounded-md bg-graphite-100 px-3 py-2 font-mono text-xs">{siteId}</code>
        </div>
      )}
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-graphite-500">Test event (run on your server)</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => copy("Command copied", curl)}>
            <Icon name="copy" size="sm" />
            Copy command
          </Button>
        </div>
        <pre className="overflow-x-auto rounded-md bg-navy-950 p-3 font-mono text-xs leading-relaxed text-graphite-100">{curl}</pre>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-xs text-success-700">
        {copied}
      </p>
    </div>
  );
}
