"use client";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center rounded-full bg-navy-900 px-5 text-sm font-semibold text-white transition-transform duration-200 ease-spring active:scale-95" data-testid="invoice-print">
      Print or save as PDF
    </button>
  );
}
