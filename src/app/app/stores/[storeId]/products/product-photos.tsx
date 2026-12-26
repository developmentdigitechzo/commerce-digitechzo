"use client";

/* eslint-disable @next/next/no-img-element -- stored renditions are already sized */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, Button, Select, cx, inputClass } from "@/components/ui";
import { attachProductImageAction, changeProductImageAction, saveSizeGuideAction } from "@/server/actions/studio";
import type { ProductImageChange, ProductImageView } from "@/server/modules/media";
import { prepareFile, UPLOAD_LIMIT } from "@/lib/prepare-photo";
import { MEDIA_KIND_LABEL } from "@/lib/media-labels";
import { Icon } from "@/components/icons";
import { Fold } from "@/components/commerce/pieces";

interface PhotosProps {
  storeId: string;
  productId: string;
  images: ProductImageView[];
  variants: { id: string; title: string }[];
  canEdit: boolean;
  maxImages: number;
}

export function ProductPhotos({ storeId, productId, images, variants, canEdit, maxImages }: PhotosProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [saved, setSaved] = useState<string | null>(null);
  const change = (imageId: string, c: ProductImageChange) =>
    start(async () => {
      setError(null);
      setSaved(null);
      try {
        const r = await changeProductImageAction(storeId, productId, imageId, c);
        if (!r.ok) setError(r.message);
        else if (c.op === "alt") setSaved(imageId);
        router.refresh();
      } catch {
        setError("The change was not saved. Check your connection and try again.");
      }
    });

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const photo = await prepareFile(file);
      if (photo.size > UPLOAD_LIMIT) return setError("That photo is too large. The limit is 8 MB.");
      const res = await fetch(`/api/app/stores/${storeId}/media`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: photo });
      const json = (await res.json().catch(() => null)) as { ok: boolean; message?: string; media?: { id: string } } | null;
      if (!res.ok || !json?.ok || !json.media) return setError(json?.message ?? "The photo could not be uploaded.");
      const r = await attachProductImageAction(storeId, productId, json.media.id);
      if (!r.ok) setError(r.message);
      router.refresh();
    } catch {
      setError("The photo could not be uploaded. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const missingAlt = images.filter((i) => !i.altText.trim()).length;
  const disabled = pending || busy;

  return (
    <div className="flex flex-col gap-4" data-testid="product-photos">
      {error && <Alert tone="danger">{error}</Alert>}
      {images.length === 0 ? (
        <p className="text-sm text-graphite-700" data-testid="no-photos">No photos yet. Shoppers see a plain name tile until you add one.</p>
      ) : (
        <ul className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
          {images.map((img, i) => (
            <li key={img.id} className={cx("flex min-w-0 flex-col gap-2", img.isPrimary && "col-span-2 xl:col-span-1")} data-testid="product-photo">
              <div className="relative">
                <img src={img.media.previewUrl} alt={img.altText || "Product photo without a description"} width={img.media.width} height={img.media.height} loading="lazy" className={cx("w-full rounded-[1.25rem] bg-graphite-100 object-contain", img.isPrimary ? "aspect-[4/3] xl:aspect-square" : "aspect-square")} />
                <span className="absolute left-2 top-2 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-medium text-graphite-900">{MEDIA_KIND_LABEL[img.media.kind]}</span>
                {img.isPrimary && <span className="absolute right-2 top-2 inline-flex animate-pop items-center gap-1 rounded-full bg-navy-900 px-2.5 py-0.5 text-xs font-semibold text-white" data-testid="main-photo"><Icon name="star" size="sm" /> Main photo</span>}
              </div>
              {canEdit ? (
                <Fold summary={`Edit photo ${i + 1}`} icon="settings">
                  <div className="flex flex-col gap-2">
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      change(img.id, { op: "alt", altText: String(new FormData(e.currentTarget).get("alt") ?? "") });
                    }}
                  >
                    <input name="alt" defaultValue={img.altText} maxLength={160} aria-label={`Description of photo ${i + 1}`} placeholder="Describe the photo" className={cx(inputClass(), "min-w-24 flex-1")} />
                    <Button type="submit" variant="secondary" size="sm" disabled={disabled}>Save</Button>
                    {saved === img.id && <p role="status" className="w-full text-xs font-medium text-success-700">Description saved.</p>}
                  </form>
                  {variants.length > 0 && (
                    <Select name={`variant-${img.id}`} aria-label={`Variant shown in photo ${i + 1}`} value={img.variantId ?? ""} disabled={disabled} onChange={(e) => change(img.id, { op: "variant", variantId: e.target.value || null })}>
                      <option value="">All variants</option>
                      {variants.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
                    </Select>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!img.isPrimary && <Button variant="secondary" size="sm" disabled={disabled} onClick={() => change(img.id, { op: "primary" })}>Make main</Button>}
                    <Button variant="ghost" size="sm" disabled={disabled || i === 0} onClick={() => change(img.id, { op: "move", direction: "up" })} aria-label={`Move photo ${i + 1} earlier`}>Earlier</Button>
                    <Button variant="ghost" size="sm" disabled={disabled || i === images.length - 1} onClick={() => change(img.id, { op: "move", direction: "down" })} aria-label={`Move photo ${i + 1} later`}>Later</Button>
                    <Button variant="ghost" size="sm" disabled={disabled} onClick={() => window.confirm("Remove this photo from the product?") && change(img.id, { op: "remove" })} aria-label={`Remove photo ${i + 1}`}>Remove</Button>
                  </div>
                  </div>
                </Fold>
              ) : (
                <p className="text-xs text-graphite-700">{img.altText || "No description"}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {missingAlt > 0 && (
        <p className="text-sm text-warning-700" data-testid="alt-warning">
          {missingAlt} photo{missingAlt === 1 ? " has" : "s have"} no description. Shoppers using a screen reader will hear the product name instead.
        </p>
      )}
      {canEdit && images.length < maxImages && (
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: busy ? "Uploading…" : "Take a photo", icon: "add" as const, camera: true },
            { label: "Choose a photo", icon: "preview" as const, camera: false },
          ].map((o) => (
            <label
              key={o.camera ? "camera" : "file"}
              className={cx(
                "relative flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[1.25rem] border-2 border-dashed px-3 text-center text-sm font-semibold transition-transform duration-200 ease-spring focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-600 hover:-translate-y-0.5 active:scale-[0.97]",
                o.camera ? "border-transparent bg-navy-900 text-white" : "border-hue bg-hue-soft text-hue-ink",
                disabled && "pointer-events-none opacity-60",
              )}
            >
              <Icon name={o.icon} size="lg" className={busy && o.camera ? "animate-spin" : undefined} />
              {o.label}
              <input type="file" accept={o.camera ? "image/*" : "image/jpeg,image/png,image/webp"} capture={o.camera ? "environment" : undefined} className="absolute inset-0 cursor-pointer opacity-0" disabled={disabled} onChange={(e) => {
                const input = e.currentTarget;
                // Emptied, so the same photo can be chosen again after a failed upload.
                void onFile(input.files?.[0]).finally(() => (input.value = ""));
              }} data-testid={o.camera ? undefined : "product-photo-input"} />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

interface GuideProps {
  storeId: string;
  productId: string;
  canEdit: boolean;
  guide: { unit: "cm" | "in"; measures: string[]; rows: { size: string; values: string[] }[] } | null;
}

/** Size guide from the merchant's own measurements. One line per size: "M, 96, 70". Nothing is converted or guessed. */
export function SizeGuideForm({ storeId, productId, canEdit, guide }: GuideProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(null);
  const [unit, setUnit] = useState<"cm" | "in">(guide?.unit ?? "cm");
  const [measures, setMeasures] = useState(guide?.measures.join(", ") ?? "");
  const [rows, setRows] = useState(guide?.rows.map((r) => [r.size, ...r.values].join(", ")).join("\n") ?? "");
  const split = (s: string) => s.split(",").map((x) => x.trim());

  const save = (clear: boolean) =>
    start(async () => {
      setMsg(null);
      const input = clear
        ? null
        : { unit, measures: split(measures).filter(Boolean), rows: rows.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const [size = "", ...values] = split(l); return { size, values }; }) };
      const r = await saveSizeGuideAction(storeId, productId, input).catch(() => ({ ok: false as const, message: "Not saved. Check your connection and try again." }));
      if (!r.ok) return setMsg({ tone: "danger", text: r.message });
      setMsg(clear ? { tone: "success", text: "Size guide removed." } : r.data.missing.length ? { tone: "warning", text: `Saved. Still empty: ${r.data.missing.slice(0, 8).join(", ")}.` } : { tone: "success", text: "Size guide saved. It now shows on the product page." });
      router.refresh();
    });

  if (!canEdit) return <p className="text-sm text-graphite-700">{guide ? `${guide.rows.length} sizes, in ${guide.unit}.` : "No size guide yet."}</p>;
  return (
    <div className="flex flex-col gap-3" data-testid="size-guide-form">
      <p className="text-sm text-graphite-700">Type your own measurements. They are shown to shoppers exactly as entered; nothing is converted, rounded or guessed.</p>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <label className="flex flex-col gap-1 text-sm font-medium text-graphite-900">
          Unit
          <Select name="unit" value={unit} onChange={(e) => setUnit(e.target.value as "cm" | "in")}>
            <option value="cm">cm</option>
            <option value="in">inches</option>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-graphite-900">
          Measurements, separated by commas
          <input value={measures} onChange={(e) => setMeasures(e.target.value)} placeholder="Chest, Length" maxLength={200} className={inputClass()} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium text-graphite-900">
        One size per line: size, then each measurement
        <textarea value={rows} onChange={(e) => setRows(e.target.value)} rows={4} placeholder={"S, 92, 68\nM, 96, 70"} maxLength={1500} className={`${inputClass()} py-2 font-mono`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => save(false)} disabled={pending}>{pending ? "Saving…" : "Save size guide"}</Button>
        {guide && <Button variant="ghost" onClick={() => save(true)} disabled={pending}>Remove size guide</Button>}
      </div>
    </div>
  );
}
