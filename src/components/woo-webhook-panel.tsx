"use client";

import { useState, useSyncExternalStore } from "react";
import { Alert, Button } from "./ui";
import { Icon } from "./icons";

const subscribe = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => "";

export const WOO_WEBHOOK_TOPICS = ["Order created", "Order updated", "Product created", "Product updated", "Product deleted"] as const;

export function wooWebhookUrl(origin: string, siteId: string): string {
  return `${origin.replace(/\/+$/, "")}/api/v1/connectors/woocommerce/webhooks/${siteId}`;
}

/** Copy button with a visible result (never colour alone). */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<string | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied");
    } catch {
      setState("Copy failed: select the text");
    }
    setTimeout(() => setState(null), 2000);
  }
  return (
    <Button type="button" variant="secondary" onClick={copy} aria-label={`Copy ${label}`}>
      <Icon name="copy" size="sm" />
      <span aria-live="polite">{state ?? "Copy"}</span>
    </Button>
  );
}

/**
 * Webhook setup instructions. The delivery URL is not secret and can be shown any time; the secret is shown
 * only when it was just issued (`secret` set) and can never be displayed again afterwards.
 */
export function WooWebhookPanel({ siteId, baseUrl, secret }: { siteId: string; baseUrl?: string; secret?: string | null }) {
  const windowOrigin = useSyncExternalStore(subscribe, browserOrigin, serverOrigin);
  const url = wooWebhookUrl(baseUrl?.trim() || windowOrigin, siteId);
  return (
    <div className="flex flex-col gap-4">
      {secret && (
        <Alert tone="warning" title="Copy the webhook secret now">
          It is shown once and cannot be displayed again. If you lose it, issue a new one.
        </Alert>
      )}
      <div>
        <div className="mb-1 text-xs font-medium text-graphite-500">Delivery URL</div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
          <code data-testid="webhook-url" className="min-w-0 flex-1 break-all rounded-md bg-graphite-100 px-3 py-2 font-mono text-xs">
            {url}
          </code>
          <CopyButton text={url} label="delivery URL" />
        </div>
      </div>
      {secret && (
        <div>
          <div className="mb-1 text-xs font-medium text-graphite-500">Webhook secret</div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <code data-testid="webhook-secret" className="min-w-0 flex-1 break-all rounded-md bg-navy-950 px-3 py-2 font-mono text-xs text-white">
              {secret}
            </code>
            <CopyButton text={secret} label="webhook secret" />
          </div>
        </div>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-graphite-700">
        <li>In WordPress, open WooCommerce, Settings, Advanced, Webhooks, and choose Add webhook.</li>
        <li>Status: Active. Delivery URL: the address above. Secret: the webhook secret. API version: WP REST API v3.</li>
        <li>
          Create one webhook for each topic: {WOO_WEBHOOK_TOPICS.join(", ")}. Other topics are accepted but not used.
        </li>
      </ol>
    </div>
  );
}
