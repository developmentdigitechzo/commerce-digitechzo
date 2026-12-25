"use client";

import { useState } from "react";
import { Card, cx, inputClass, SectionTitle } from "@/components/ui";
import { Icon } from "@/components/icons";
import type { Choice } from "./design-editor";
import { S } from "./strings";

/**
 * Device preview of the SAVED draft with real data. The frame is the authenticated preview route
 * (same origin, noindex). Unsaved browser edits are not shown: the panel says so.
 */
export function PreviewPanel({ storeId, dirty, savedKey, categories, products }: { storeId: string; dirty: boolean; savedKey: unknown; categories: Choice[]; products: Choice[] }) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [path, setPath] = useState("");
  const [nonce, setNonce] = useState(0);
  const base = `/app/stores/${storeId}/preview`;
  const src = `${base}${path}`;
  const pages: { value: string; label: string }[] = [
    { value: "", label: S.previewHome },
    { value: "/shop", label: S.previewShop },
    ...categories.slice(0, 12).map((c) => ({ value: `/shop?category=${encodeURIComponent(c.slug)}`, label: S.previewCategory(c.name) })),
    ...products.slice(0, 12).map((x) => ({ value: `/products/${x.slug}`, label: S.previewProduct(x.name) })),
    { value: "/cart", label: S.previewCart },
  ];
  const tab = (d: "desktop" | "mobile", label: string) => (
    <button type="button" role="radio" aria-checked={device === d} onClick={() => setDevice(d)} data-testid={`device-${d}`} className={cx("inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium md:min-h-10", device === d ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-900 hover:bg-graphite-50")}>
      {label}
    </button>
  );
  return (
    <Card>
      <div className="border-b border-graphite-200 px-4 py-3">
        <SectionTitle icon="preview">{S.previewTitle}</SectionTitle>
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">
        <p className="text-sm text-graphite-700">{S.previewNote}</p>
        {dirty && <p className="text-sm text-warning-700" data-testid="preview-stale">{S.publishNeedsSave}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <div role="radiogroup" aria-label="Device" className="flex gap-2">
            {tab("desktop", S.previewDesktop)}
            {tab("mobile", S.previewMobile)}
          </div>
          <div className="min-w-0 flex-1 basis-56">
            <label htmlFor="preview-page" className="mb-1 block text-xs font-medium text-graphite-500">{S.previewPage}</label>
            <select id="preview-page" className={inputClass()} value={path} onChange={(e) => setPath(e.target.value)} data-testid="preview-page">
              {pages.map((p) => (
                <option key={p.value || "home"} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <button type="button" onClick={() => setNonce((n) => n + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-graphite-300 bg-white px-3 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-10">
            {S.previewReload}
          </button>
          <a href={src} target="_blank" rel="noopener" data-testid="preview-open" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-graphite-300 bg-white px-3 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-10">
            <Icon name="external" size="sm" /> {S.previewOpen}
          </a>
        </div>
        <div className="overflow-x-auto rounded-md border border-graphite-200 bg-graphite-100 p-2 sm:p-4">
          <iframe
            key={`${JSON.stringify(savedKey)}-${nonce}-${device}`}
            title={S.previewFrameTitle}
            src={src}
            data-testid="preview-frame"
            data-device={device}
            className="mx-auto block max-w-full rounded border border-graphite-300 bg-white"
            style={{ width: device === "mobile" ? 390 : "100%", height: device === "mobile" ? 720 : 640 }}
          />
        </div>
      </div>
    </Card>
  );
}
