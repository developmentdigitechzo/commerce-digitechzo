import Link from "next/link";
import type { AssistantCard } from "@/lib/assistant-types";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";

const frame = "mt-2 rounded-[var(--radius-card)] border border-graphite-200 bg-graphite-50 p-3 text-sm";
const title = "text-xs font-medium text-graphite-500";

function More({ href, label = "Open" }: { href?: string; label?: string }) {
  if (!href) return null;
  return (
    <Link href={href} className="mt-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent-700 underline-offset-2 hover:underline">
      {label}
      <Icon name="next" size="sm" />
    </Link>
  );
}

function Swatches({ colours, label }: { colours: string[]; label: string }) {
  return (
    <div>
      <div className={title}>{label}</div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {colours.length === 0 && <span className="text-graphite-500">None</span>}
        {colours.map((c) => (
          <span key={c} className="inline-flex items-center gap-1.5 rounded-md border border-graphite-200 bg-white py-1 pl-1 pr-2 font-mono text-xs">
            <span aria-hidden="true" className="size-5 rounded border border-graphite-300" style={{ backgroundColor: c }} />
            {c}
          </span>
        ))}
      </div>
    </div>
  );
}

const checkGlyph = { complete: "✓", not_started: "•", unavailable: "–" } as const;
const checkWord = { complete: "Done", not_started: "To do", unavailable: "Not available yet" } as const;

export function AssistantCardView({ card }: { card: AssistantCard }) {
  switch (card.kind) {
    case "orders_summary":
      return (
        <div className={frame} data-testid="card-orders-summary">
          <div className={title}>{card.title}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums text-navy-900" data-testid="orders-total">
              {card.total}
            </span>
            <span className="text-graphite-500">{card.total === 1 ? "order" : "orders"}</span>
          </div>
          {card.byCurrency.length > 0 && (
            <ul className="mt-2 flex flex-col gap-0.5">
              {card.byCurrency.map((c) => (
                <li key={c.currency} className="flex justify-between gap-3">
                  <span className="text-graphite-500">
                    {c.orders} in {c.currency}
                  </span>
                  <span className="font-medium tabular-nums">{c.value}</span>
                </li>
              ))}
            </ul>
          )}
          {card.byStatus.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {card.byStatus.map((s) => (
                <span key={s.label} className="rounded-full border border-graphite-200 bg-white px-2 py-0.5 text-xs">
                  {s.label} <span className="font-medium tabular-nums">{s.count}</span>
                </span>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-graphite-500">{card.note}</p>
          <More href={card.href} label="Open orders" />
        </div>
      );
    case "list":
      return (
        <div className={frame}>
          <div className={title}>{card.title}</div>
          {card.items.length === 0 ? (
            <p className="mt-1 text-graphite-500">{card.empty ?? "Nothing to show."}</p>
          ) : (
            <ul className="mt-1 divide-y divide-graphite-200">
              {card.items.map((i, n) => {
                const body = (
                  <>
                    <span className="min-w-0 truncate font-medium">{i.primary}</span>
                    {i.secondary && <span className="shrink-0 text-xs text-graphite-500">{i.secondary}</span>}
                  </>
                );
                return (
                  <li key={n}>
                    {i.href ? (
                      <Link href={i.href} className="flex min-h-11 items-center justify-between gap-3 hover:text-accent-700">
                        {body}
                      </Link>
                    ) : (
                      <div className="flex min-h-9 items-center justify-between gap-3">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <More href={card.href} label={card.hrefLabel} />
        </div>
      );
    case "product":
      return (
        <div className={frame} data-testid="card-product">
          <div className={title}>{card.title}</div>
          <div className="mt-1 font-medium text-navy-900">{card.name}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-graphite-700">
            <span className="tabular-nums">{card.price}</span>
            {card.stock && <span>{card.stock}</span>}
            <span className="text-graphite-500">{card.status}</span>
          </div>
          <More href={card.href} label="Open product" />
        </div>
      );
    case "change":
      return (
        <div className={frame}>
          <div className={title}>{card.title}</div>
          <dl className="mt-1 flex flex-col gap-1.5">
            {card.rows.map((r) => (
              <div key={r.label}>
                <dt className="text-xs text-graphite-500">{r.label}</dt>
                <dd className="break-words">
                  <span className="text-graphite-500 line-through decoration-graphite-300">{r.before}</span> <span aria-hidden="true">→</span>
                  <span className="sr-only"> changed to </span> <span className="font-medium">{r.after}</span>
                </dd>
              </div>
            ))}
          </dl>
          <More href={card.href} label={card.hrefLabel} />
        </div>
      );
    case "colours":
      return (
        <div className={frame} data-testid="card-colours">
          <div className={title}>{card.title}</div>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <Swatches colours={card.before} label="Before" />
            <Swatches colours={card.after} label="Now" />
          </div>
          {card.note && <p className="mt-2 text-xs text-graphite-500">{card.note}</p>}
          <More href={card.href} label="Open brand profile" />
        </div>
      );
    case "checklist":
      return (
        <div className={frame}>
          <div className={title}>{card.title}</div>
          <ul className="mt-1 flex flex-col gap-1">
            {card.items.map((i) => (
              <li key={i.label} className="flex items-start gap-2">
                <span aria-hidden="true" className={cx("mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs", i.state === "complete" ? "bg-success-50 text-success-700" : "bg-graphite-100 text-graphite-500")}>
                  {checkGlyph[i.state]}
                </span>
                <span>
                  {i.label} <span className="text-xs text-graphite-500">· {checkWord[i.state]}</span>
                </span>
              </li>
            ))}
          </ul>
          <More href={card.href} label="Open store" />
        </div>
      );
    case "link":
      return (
        <div className={frame}>
          <div className={title}>{card.title}</div>
          <More href={card.href} label={card.label} />
        </div>
      );
    case "facts":
      return (
        <div className={frame}>
          <div className={title}>{card.title}</div>
          <dl className="mt-1 flex flex-col gap-1">
            {card.rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-3">
                <dt className="text-graphite-500">{r.label}</dt>
                <dd className="min-w-0 break-words text-right font-medium">{r.value}</dd>
              </div>
            ))}
          </dl>
          <More href={card.href} label={card.hrefLabel} />
        </div>
      );
  }
}
