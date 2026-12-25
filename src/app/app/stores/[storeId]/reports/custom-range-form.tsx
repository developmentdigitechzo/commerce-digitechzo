/** Plain GET form (works without JavaScript): the server validates the dates and says what is wrong. */
export function CustomRangeForm({ tab, from, to, maxDays }: { tab: string; from: string; to: string; maxDays: number }) {
  const input = "min-h-11 rounded-[var(--radius-control)] border border-graphite-400 bg-white px-3 text-base text-graphite-900 md:min-h-10 md:text-sm";
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="tab" value={tab} />
      <input type="hidden" name="range" value="custom" />
      <label className="flex flex-col gap-1 text-sm font-medium text-graphite-900">
        From
        <input type="date" name="from" defaultValue={from} required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-graphite-900">
        To
        <input type="date" name="to" defaultValue={to} required className={input} />
      </label>
      <button type="submit" className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] bg-navy-900 px-4 text-sm font-medium text-white transition-transform duration-200 ease-spring hover:bg-navy-800 active:scale-95 md:min-h-10">
        Show report
      </button>
      <p className="basis-full text-xs text-graphite-500">Up to {maxDays} days, ending today or earlier.</p>
    </form>
  );
}
