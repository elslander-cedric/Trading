"use client";

import { useMemo, useState } from "react";
import { PeriodPicker } from "./PeriodPicker";
import { periods } from "@/lib/history/periods";
import type { HistoryType } from "@/lib/history/type-pnl";
import { tradeStats, type ClosedTrade } from "@/lib/trades/closed-trades";
import { pct, pnlClass, signedMoney } from "@/lib/format";
import { OPEN_IDEA_EVENT } from "./IdeasPanel";

/** Trades tab: statistics per Instrument Type and the Closed Trades of a period. */

const LABEL: Record<HistoryType, string> = { ETF: "ETFs", Stock: "Stocks", Option: "Options", CFD: "CFDs" };
const ENDED: Record<ClosedTrade["endedBy"], string> = { trade: "", expiry: "expired", assignment: "assigned", exercise: "exercised" };

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

export function TradesPanel({
  trades,
  firstDate,
  today,
  baseCurrency,
  ideas = {},
}: {
  trades: ClosedTrade[];
  firstDate: string;
  today: string;
  baseCurrency: string;
  /** The Trade Ideas each Closed Trade came from, by trade id. */
  ideas?: Record<string, { id: string; label: string }[]>;
}) {
  const options = useMemo(() => periods([firstDate, ...trades.map((t) => t.closed)], today), [trades, firstDate, today]);
  const [periodId, setPeriodId] = useState("ytd");
  const [type, setType] = useState<HistoryType | "all">("all");
  const period = options.find((p) => p.id === periodId) ?? options[0];

  const stats = useMemo(() => tradeStats(trades, period.from, period.to), [trades, period]);
  const shown = trades.filter((t) => t.closed >= period.from && t.closed <= period.to && (type === "all" || t.type === type));
  const money = (v: number | null) => (v === null ? "—" : signedMoney(v, baseCurrency));
  const th = "px-3 py-2 font-medium";
  const td = "whitespace-nowrap px-3 py-2";

  return (
    <div className="space-y-6">
      <PeriodPicker options={options} value={period.id} onChange={setPeriodId} />

      {stats.length === 0 ? (
        <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">No Closed Trades in this period.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-current/10">
          <table className="w-full text-sm">
            <caption className="sr-only">Closed Trades per type, {period.label}</caption>
            <thead className="text-xs uppercase tracking-wide opacity-60">
              <tr>
                <th className={`${th} text-left`}>Type</th>
                <th className={`${th} text-right`}>Trades</th>
                <th className={`${th} text-right`}>Win rate</th>
                <th className={`${th} text-right`}>Average win</th>
                <th className={`${th} text-right`}>Average loss</th>
                <th className={`${th} text-right`}>Total {baseCurrency}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-current/10">
              {stats.map((s) => (
                <tr key={s.type}>
                  <td className={td}>{LABEL[s.type]}</td>
                  <td className={`${td} text-right`}>{s.count}</td>
                  <td className={`${td} text-right`}>
                    {pct(s.winRate, 0)} <span className="text-xs opacity-50">{s.wins}/{s.count}</span>
                  </td>
                  <td className={`${td} text-right ${pnlClass(s.averageWin)}`}>{money(s.averageWin)}</td>
                  <td className={`${td} text-right ${pnlClass(s.averageLoss)}`}>{money(s.averageLoss)}</td>
                  <td className={`${td} text-right font-semibold ${pnlClass(s.total)}`}>{money(s.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {stats.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="font-semibold">
              Closed Trades <span className="text-sm font-normal opacity-50">{shown.length}</span>
            </h3>
            <div role="radiogroup" aria-label="Type" className="flex flex-wrap gap-1">
              {(["all", ...stats.map((s) => s.type)] as const).map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={t === type}
                  onClick={() => setType(t)}
                  className={`rounded-md border px-2.5 py-0.5 text-xs ${t === type ? "border-current font-semibold" : "border-current/15 opacity-70 hover:opacity-100"}`}
                >
                  {t === "all" ? "All types" : LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-current/10">
            <table className="w-full text-sm">
              <caption className="sr-only">Closed Trades, {period.label}</caption>
              <thead className="text-xs uppercase tracking-wide opacity-60">
                <tr>
                  <th className={`${th} text-left`}>Closed</th>
                  <th className={`${th} text-left`}>Type</th>
                  <th className={`${th} text-left`}>Instrument</th>
                  <th className={`${th} text-right`}>Days held</th>
                  <th className={`${th} text-right`}>P&amp;L</th>
                  <th className={`${th} text-right`}>P&amp;L {baseCurrency}</th>
                  <th className={`${th} text-right`}>Return</th>
                  <th className={`${th} text-left`}>Idea</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-current/10">
                {shown.map((t) => (
                  <tr key={t.id}>
                    <td className={td}>{shortDate(t.closed)}</td>
                    <td className={td}>{t.type}</td>
                    <td className={td}>
                      {t.symbol}
                      {t.legs > 1 && <span className="ml-1 text-xs opacity-50">{t.legs} Legs</span>}
                      {ENDED[t.endedBy] && <span className="ml-1 text-xs opacity-50">{ENDED[t.endedBy]}</span>}
                      {t.openedBeforeHistory && <span className="ml-1 text-xs opacity-50">opened before {shortDate(firstDate)}</span>}
                    </td>
                    <td className={`${td} text-right`}>{t.holdingDays ?? "—"}</td>
                    <td className={`${td} text-right ${pnlClass(t.pnlLocal)}`}>{signedMoney(t.pnlLocal, t.currency || baseCurrency)}</td>
                    <td className={`${td} text-right ${pnlClass(t.pnlBase)}`}>{money(t.pnlBase)}</td>
                    <td className={`${td} text-right ${pnlClass(t.tradeReturn)}`}>{t.tradeReturn === null ? "—" : pct(t.tradeReturn, 1, true)}</td>
                    <td className={td}>
                      {(ideas[t.id] ?? []).map((i) => (
                        <button
                          key={i.id}
                          className="mr-2 text-xs underline-offset-2 hover:underline"
                          title="Open the Trade Idea"
                          onClick={() => {
                            window.dispatchEvent(new CustomEvent(OPEN_IDEA_EVENT, { detail: i.id }));
                            window.location.hash = "ideas";
                          }}
                        >
                          {i.label}
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="text-xs opacity-60">
        A Closed Trade runs from a Position starting at zero until it is back at zero; Legs opened together in one Combo count as one.
        P&amp;L is net of commissions, converted at the closing day&apos;s rate. Return is measured on the amount paid to open (Stocks,
        ETFs, CFDs), the premium (single Options) or the Max Loss (Combos). An assigned or exercised Option closes at its intrinsic value,
        and the shares start at that day&apos;s market price, unlike IBKR&apos;s statements, where the premium adjusts the shares&apos; cost.
        Trades opened before {shortDate(firstDate)} use IBKR&apos;s realized P&amp;L, so they have no Return or holding period. Idea shows the
        Trade Idea an order in the trade was placed from, found through the Order Journal.
      </p>
    </div>
  );
}
