"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center rounded border border-black px-4 text-sm font-medium" data-testid="invoice-print">
      Print or save as PDF
    </button>
  );
}
