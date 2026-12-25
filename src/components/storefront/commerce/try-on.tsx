"use client";

import { useEffect, useRef, useState } from "react";

const btn = "on-primary inline-flex min-h-11 items-center justify-center rounded-sf bg-sf-primary px-5 text-sm font-medium text-sf-on-primary disabled:opacity-40";
const ghost = "inline-flex min-h-11 items-center justify-center rounded-sf border border-sf-border px-4 text-sm text-sf-text hover:bg-sf-surface";
const MAX_BYTES = 6 * 1024 * 1024;

/**
 * Virtual try-on. Rendered only when the server says the store really offers it. The shopper's photo goes
 * to the server for one request and is not stored; the result lives only in this browser tab until the
 * shopper saves it to their own device.
 */
export function TryOn({ slug, productSlug, productName, resultLabel }: { slug: string; productSlug: string; productName: string; resultLabel: string }) {
  const [step, setStep] = useState<"closed" | "consent" | "photo" | "working" | "result">("closed");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => { if (result) URL.revokeObjectURL(result); }, [result]);
  useEffect(() => { if (step !== "closed") heading.current?.focus(); }, [step]);

  async function send(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) return setError("That photo is too large. Choose one under 6 MB.");
    setStep("working");
    try {
      const body = new FormData();
      body.set("photo", file);
      body.set("product", productSlug);
      body.set("consent", "yes");
      const res = await fetch(`/api/storefront/${encodeURIComponent(slug)}/try-on`, { method: "POST", body });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(j?.message ?? "The preview could not be made. Please try again later.");
        return setStep("photo");
      }
      setResult(URL.createObjectURL(await res.blob()));
      setStep("result");
    } catch {
      setError("The preview could not be made. Check your connection and try again.");
      setStep("photo");
    }
  }

  const close = () => {
    setStep("closed");
    setResult(null);
    setError(null);
    setAgreed(false);
  };

  if (step === "closed") {
    return (
      <button type="button" className={ghost} onClick={() => setStep("consent")} data-testid="try-on-open">
        Try it on with your photo
      </button>
    );
  }

  return (
    <section className="flex flex-col gap-3 rounded-sf border border-sf-border bg-sf-surface p-4" aria-labelledby="try-on-title" data-testid="try-on">
      <h2 id="try-on-title" ref={heading} tabIndex={-1} className="text-base font-medium text-sf-text outline-none">Try on: {productName}</h2>
      {error && <p role="alert" className="text-sm text-sf-text" data-testid="try-on-error">{error}</p>}

      {step === "consent" && (
        <>
          <ul className="list-disc pl-5 text-sm text-sf-text" data-testid="try-on-consent">
            <li>Your photo is sent to this store&apos;s AI provider to make one preview picture.</li>
            <li>This store does not keep your photo or the preview. They stay on your device unless you save the picture yourself.</li>
            <li>The picture is made by AI. Colour, size and fit can differ from the real item.</li>
          </ul>
          <label className="flex min-h-11 items-center gap-3 text-sm text-sf-text">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="h-5 w-5" data-testid="try-on-agree" />
            I agree to send my photo for this preview.
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn} disabled={!agreed} onClick={() => setStep("photo")} data-testid="try-on-continue">Continue</button>
            <button type="button" className={ghost} onClick={close}>Cancel</button>
          </div>
        </>
      )}

      {step === "photo" && (
        <>
          <p className="text-sm text-sf-text">Use a clear, front-facing photo of yourself.</p>
          <div className="flex flex-wrap gap-2">
            <label className={`${btn} relative cursor-pointer`}>
              Take a photo
              <input type="file" accept="image/*" capture="user" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => void send(e.target.files?.[0])} />
            </label>
            <label className={`${ghost} relative cursor-pointer`}>
              Choose a photo
              <input type="file" accept="image/jpeg,image/png,image/webp" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => void send(e.target.files?.[0])} data-testid="try-on-file" />
            </label>
            <button type="button" className={ghost} onClick={close}>Cancel</button>
          </div>
        </>
      )}

      {step === "working" && <p role="status" className="text-sm text-sf-text">Making your preview. This can take up to a minute…</p>}

      {step === "result" && result && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- in-memory preview, never uploaded or stored */}
          <img src={result} alt={`AI preview of you wearing ${productName}`} className="h-auto w-full max-w-sm rounded-sf border border-sf-border" data-testid="try-on-result" />
          <p className="text-sm font-medium text-sf-text" data-testid="try-on-label">{resultLabel}</p>
          <div className="flex flex-wrap gap-2">
            <a href={result} download="try-on-preview.webp" className={btn}>Save to my device</a>
            <button type="button" className={ghost} onClick={() => { setResult(null); setStep("photo"); }}>Try another photo</button>
            <button type="button" className={ghost} onClick={close}>Close and discard</button>
          </div>
        </>
      )}
    </section>
  );
}
