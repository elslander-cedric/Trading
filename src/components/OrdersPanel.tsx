"use client";

import { useRef, useState, useTransition } from "react";
import { searchAction, type SearchResult } from "@/app/ideas/actions";
import { cancelOrderAction, ordersAction } from "@/app/orders/actions";
import { isWorking, type JournalEntry, type TradingModeInfo, type WorkingOrder } from "@/lib/backend/orders";
import { money, num } from "@/lib/format";
import { useOrderEvent, useTradingMode } from "./orderEvents";
import { openOrderTicket } from "./OrderTicket";

/**
 * Orders tab: a new Stock or ETF order, the orders working at IBKR with cancel, and the Order
 * Journal. Orders start from many places (Positions, the Combo builder, Trade Ideas); this is
 * the one place that lists them all. It updates itself on each pushed order event.
 */
export function OrdersPanel({
  open: initialOpen,
  journal: initialJournal,
  ideas,
  initialMode,
  problem,
}: {
  open: WorkingOrder[];
  journal: JournalEntry[];
  /** Trade Idea labels by id, for the journal's links. */
  ideas: Record<string, string>;
  initialMode: TradingModeInfo | null;
  problem: string | null;
}) {
  // The latest of the server's render (the page refreshes itself) and this panel's own reloads.
  const [data, setData] = useState({ from: initialOpen, open: initialOpen, journal: initialJournal });
  if (data.from !== initialOpen) setData({ from: initialOpen, open: initialOpen, journal: initialJournal });
  const { open, journal } = data;
  const [message, setMessage] = useState<string | null>(problem);
  const [mode] = useTradingMode(initialMode);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);


  const reload = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await ordersAction();
      if (r.ok) setData((d) => ({ ...d, open: r.open, journal: r.journal }));
    }, 500);
  };
  useOrderEvent("orderStatus", reload);
  useOrderEvent("orderError", reload);
  useOrderEvent("execution", reload);

  const ours = new Map(journal.map((e) => [e.id, e]));
  const trading = mode?.mode === "trading";
  const cancel = (journalId: string) =>
    startTransition(async () => {
      const r = await cancelOrderAction(journalId);
      setMessage(r.ok ? null : r.message);
      reload();
    });

  return (
    <div className="space-y-8">
      <NewOrder />
      {message && <p className="text-sm text-rose-600">{message}</p>}

      <section>
        <h2 className="mb-3 text-lg font-semibold">
          Working at IBKR <span className="text-sm font-normal opacity-50">{open.length}</span>
        </h2>
        {open.length === 0 ? (
          <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No working orders.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-current/10">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-xs uppercase tracking-wide opacity-60">
                <tr>
                  {["Order", "Instrument", "Side", "Qty", "Limit", "TIF", "Status", ""].map((h, i) => (
                    <th key={i} className={`px-3 py-2 font-medium ${i >= 3 && i <= 4 ? "text-right" : "text-left"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {open.map((o) => {
                  const entry = o.orderRef ? ours.get(o.orderRef) : undefined;
                  return (
                    <tr key={o.permId || o.orderId}>
                      <td className="px-3 py-2">{o.orderId}</td>
                      <td className="px-3 py-2">
                        {o.secType === "BAG" ? `${o.symbol} Combo` : (o.localSymbol ?? o.symbol)} <span className="text-xs opacity-50">{o.currency}</span>
                      </td>
                      <td className="px-3 py-2">{o.action === "BUY" ? "Buy" : "Sell"}</td>
                      <td className="px-3 py-2 text-right">
                        {o.remaining !== o.quantity ? `${num(o.quantity - o.remaining, 0)}/` : ""}
                        {num(o.quantity, 0)}
                      </td>
                      <td className="px-3 py-2 text-right">{o.limitPrice === null ? o.orderType : num(o.limitPrice)}</td>
                      <td className="px-3 py-2">{o.timeInForce}</td>
                      <td className="px-3 py-2">{o.status}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {entry ? (
                          <button
                            className={button}
                            disabled={pending || !trading}
                            title={trading ? "Cancel this order" : "Cancelling needs Trading Mode"}
                            onClick={() => cancel(entry.id)}
                          >
                            Cancel
                          </button>
                        ) : (
                          <span className="text-xs opacity-50">Placed outside this app</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {open.length > 0 && !trading && <p className="mt-2 text-xs opacity-60">Cancelling needs Trading Mode. Orders placed outside this app are cancelled where they were placed.</p>}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">
          Order Journal <span className="text-sm font-normal opacity-50">latest {journal.length}</span>
        </h2>
        {journal.length === 0 ? (
          <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No Order Reviews yet.</p>
        ) : (
          <ul className="divide-y divide-current/10 rounded-lg border border-current/10 text-sm">
            {journal.map((e) => (
              <JournalRow key={e.id} entry={e} idea={e.tradeIdeaId ? (ideas[e.tradeIdeaId] ?? "a deleted Trade Idea") : null} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs opacity-60">Every Order Review, refused ones included, and every order this app placed, with each status change, Execution and cancel.</p>
      </section>
    </div>
  );
}

function JournalRow({ entry: e, idea }: { entry: JournalEntry; idea: string | null }) {
  const a = e.assessment;
  const description = a?.description || String(e.ticket.description ?? "") || e.id;
  const tone = e.state === "refused" || e.state === "what-if failed" ? "text-rose-600" : isWorking(e) ? "text-amber-600" : "";
  return (
    <li>
      <details>
        <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 px-3 py-2 hover:bg-current/5">
          <span className="whitespace-nowrap opacity-60">{new Date(e.createdAt).toLocaleString("nl-BE")}</span>
          <span className="font-medium">{description}</span>
          <span className={`text-xs uppercase tracking-wide ${tone}`}>{e.state}</span>
          {e.ibOrderId !== null && <span className="text-xs opacity-50">order {e.ibOrderId}</span>}
          {idea && <span className="text-xs opacity-70">Idea: {idea}</span>}
          {a?.maxLoss != null && <span className="ml-auto text-xs opacity-60">Max Loss {money(a.maxLoss, a.currency ?? "USD")}</span>}
        </summary>
        <div className="space-y-2 px-3 pb-3 text-xs">
          {a && a.refusals.length > 0 && (
            <ul className="list-disc pl-5 text-rose-600">
              {a.refusals.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          <ol className="space-y-0.5 opacity-80">
            {e.events.map((ev, i) => (
              <li key={i}>
                <span className="opacity-60">{new Date(ev.time).toLocaleTimeString("nl-BE")}</span> {ev.kind} {eventDetail(ev.data)}
              </li>
            ))}
          </ol>
          <p className="opacity-50">
            {e.id} · {e.account}
          </p>
        </div>
      </details>
    </li>
  );
}

/** A short line for a journal event's data: a status, an IBKR error, a fill. */
function eventDetail(data: Record<string, unknown>): string {
  if (typeof data.status === "string") return `${data.status}${typeof data.filled === "number" && data.filled > 0 ? `, filled ${data.filled}` : ""}`;
  if (typeof data.code === "number") return `IBKR ${data.code}: ${String(data.message ?? "")}`;
  const x = data.execution as { shares?: number; price?: number; label?: string } | undefined;
  if (x) return `${x.label ?? ""} ${x.shares ?? ""} at ${x.price ?? ""}`;
  if (Array.isArray(data.refusals)) return data.refusals.join(" ");
  return "";
}

function NewOrder() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [searching, startTransition] = useTransition();
  return (
    <section className="rounded-lg border border-current/10 p-4">
      <h2 className="mb-1 text-lg font-semibold">New order</h2>
      <p className="mb-3 text-sm opacity-60">
        A Stock or ETF limit order. Option Combos start in the Combo builder on the Options tab; a Trade Idea&apos;s order from the idea itself.
      </p>
      <form
        className="flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => setResult(await searchAction(query)));
        }}
      >
        <label className="sr-only" htmlFor="order-search">
          Ticker or company name
        </label>
        <input id="order-search" className={input} placeholder="Ticker or company name" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className={button} disabled={searching || query.trim() === ""}>
          {searching ? "Searching…" : "Search"}
        </button>
      </form>
      {result?.state === "backend-down" && <p className="mt-3 text-sm opacity-70">Search needs the trading backend and IB Gateway.</p>}
      {result?.state === "error" && <p className="mt-3 text-sm text-rose-600">{result.message}</p>}
      {result?.state === "ok" && result.instruments.length === 0 && <p className="mt-3 text-sm opacity-70">No Stocks or ETFs found.</p>}
      {result?.state === "ok" && result.instruments.length > 0 && (
        <ul className="mt-3 max-w-xl divide-y divide-current/10 rounded-lg border border-current/10 text-sm">
          {result.instruments.map((i) => (
            <li key={i.conid}>
              <button className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-current/5" onClick={() => openOrderTicket({ kind: "stock", conid: i.conid })}>
                <span className="font-semibold">{i.symbol}</span>
                <span className="truncate opacity-70">{i.name}</span>
                <span className="ml-auto whitespace-nowrap text-xs opacity-50">
                  {i.type} · {i.exchange} · {i.currency}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const input = "w-full rounded-md border border-current/20 bg-transparent px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)]";
const button = "rounded-md border border-current/20 px-3 py-1.5 text-sm font-medium hover:bg-current/5 disabled:opacity-40";
