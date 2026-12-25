"use client";

import { useState } from "react";
import { Panel } from "@/components/studio/panel";
import { cx, inputClass } from "@/components/ui";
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
    <button type="button" role="radio" aria-checked={device === d} onClick={() => setDevice(d)} data-testid={`device-${d}`} className={cx("inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-medium md:min-h-10", device === d ? "border-navy-900 bg-navy-900 text-white" : "border-graphite-300 bg-white text-graphite-900 hover:bg-graphite-50")}>
      {label}
    </button>
  );
  return (
    <Panel hue="violet" scene="globe" title={S.previewTitle} note={S.previewNote}>
      <div className="flex flex-col gap-4">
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
          <button type="button" onClick={() => setNonce((n) => n + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-graphite-300 bg-white px-3 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-10">
            {S.previewReload}
          </button>
          <a href={src} target="_blank" rel="noopener" data-testid="preview-open" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-graphite-300 bg-white px-3 text-sm font-medium text-graphite-900 hover:bg-graphite-50 md:min-h-10">
            <Icon name="external" size="sm" /> {S.previewOpen}
          </a>
        </div>
        <div className="overflow-x-auto rounded-[1.5rem] bg-hue-soft p-3 sm:p-6">
          <div className={cx("mx-auto w-fit max-w-full overflow-hidden bg-navy-900 shadow-e4", device === "mobile" ? "rounded-[2.25rem] p-2.5" : "rounded-2xl p-1.5 !w-full")}>
            <iframe
              key={`${JSON.stringify(savedKey)}-${nonce}-${device}`}
              title={S.previewFrameTitle}
              src={src}
              data-testid="preview-frame"
              data-device={device}
              className={cx("block max-w-full bg-white", device === "mobile" ? "rounded-[1.65rem]" : "rounded-xl")}
              style={{ width: device === "mobile" ? 390 : "100%", height: device === "mobile" ? 720 : 640 }}
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}
