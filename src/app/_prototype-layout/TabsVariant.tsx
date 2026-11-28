"use client";
// PROTOTYPE: variant B of the Portfolio layout (tabs). Throwaway.
import { useState } from "react";
import { LineChart } from "@/components/LineChart";
import { money, pnlClass, signedMoney } from "@/lib/format";
import { AllocationBars, PositionTable, Stat, pct } from "./bits";
import type { PrototypeData } from "./data";

const TABS = ["Overview", "Positions", "Performance", "Income"] as const;

export function TabsVariant({ data }: { data: PrototypeData }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  if (data.portfolio.state !== "ok") return null;
  const p = data.portfolio.portfolio;
  const c = p.baseCurrency;
  const perf = data.performance;
  const ytd = data.ytd.state === "ok" ? data.ytd.ytd : null;

  return (
    <div>
      <nav className="mb-6 flex gap-1 border-b border-current/10">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${t === tab ? "border-[var(--series-1)]" : "border-transparent opacity-60 hover:opacity-100"}`}
          >
            {t}
          </button>
        ))}
      </nav>

      {tab === "Overview" && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
            <Stat label="Net liquidation" value={money(p.totals.netLiquidation, c)} />
            <Stat label="Today" value={p.totals.dailyPnl === null ? "—" : signedMoney(p.totals.dailyPnl, c)} tone={p.totals.dailyPnl} />
            <Stat label="Unrealized" value={signedMoney(p.totals.unrealizedPnl, c)} tone={p.totals.unrealizedPnl} />
            <Stat label="12 m return" value={perf ? pct(perf.totalReturn, 2, true) : "—"} tone={perf?.totalReturn ?? null} />
          </div>
          {data.allocation && (
            <div className="grid gap-8 md:grid-cols-2">
              {data.allocation.map((d) => (
                <div key={d.dimension}>
                  <h3 className="mb-2 text-sm font-medium">{d.dimension}</h3>
                  <AllocationBars slices={d.slices} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "Positions" && (
        <div className="space-y-6">
          <PositionTable positions={p.positions} base={c} />
          <div className="grid gap-6 md:grid-cols-2 text-sm">
            <div>
              <h3 className="mb-2 font-medium">Cash</h3>
              {p.cash.map((x) => (
                <div key={x.currency} className="flex justify-between">
                  <span>{x.currency}</span>
                  <span>{money(x.balance, x.currency)}</span>
                </div>
              ))}
            </div>
            <div>
              <h3 className="mb-2 font-medium">Open orders</h3>
              <p className="opacity-60">{p.openOrders.length === 0 ? "None." : `${p.openOrders.length} open`}</p>
            </div>
          </div>
        </div>
      )}

      {tab === "Performance" && !perf && (
        <p className="text-sm opacity-60">Performance data isn&apos;t available yet. IBKR answers this at most every 15 minutes; it appears on a later refresh.</p>
      )}

      {tab === "Performance" && perf && (
        <div className="space-y-6">
          <LineChart title="Cumulative return (TWR)" points={perf.points.map((x) => ({ date: x.date, value: x.cumulativeReturn }))} format={{ kind: "percent" }} zeroLine />
          <LineChart title="Account value" points={perf.points.map((x) => ({ date: x.date, value: x.accountValue }))} format={{ kind: "money", currency: c }} />
          <div className="flex flex-wrap gap-2 text-sm">
            {perf.monthly.map((m) => (
              <span key={m.month} className="rounded border border-current/10 px-2 py-1">
                {m.month} <span className={pnlClass(m.return)}>{pct(m.return, 1, true)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {tab === "Income" && (
        <div className="space-y-6 text-sm">
          {!ytd ? (
            <p className="opacity-60">Flex report not available.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
                <Stat label="Realized YTD" value={signedMoney(ytd.realized.totalBase, c)} tone={ytd.realized.totalBase} />
                <Stat label="Dividends gross" value={signedMoney(ytd.dividends.grossBase, c)} tone={ytd.dividends.grossBase} />
                <Stat label="Withholding tax" value={signedMoney(ytd.dividends.withholdingBase, c)} tone={ytd.dividends.withholdingBase} />
                <Stat label="Dividends net" value={signedMoney(ytd.dividends.netBase, c)} tone={ytd.dividends.netBase} />
              </div>
              <div className="grid gap-8 md:grid-cols-2">
                <div>
                  <h3 className="mb-2 font-medium">Realized per underlying</h3>
                  {ytd.realized.bySymbol.map((r) => (
                    <div key={r.symbol} className="flex justify-between border-b border-current/10 py-1">
                      <span>{r.symbol}</span>
                      <span className={pnlClass(r.realizedBase)}>{signedMoney(r.realizedBase, c)}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <h3 className="mb-2 font-medium">Dividends per instrument</h3>
                  {ytd.dividends.bySymbol.map((d) => (
                    <div key={d.symbol} className="flex justify-between border-b border-current/10 py-1">
                      <span>{d.symbol}</span>
                      <span className={pnlClass(d.netBase)}>{signedMoney(d.netBase, c)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
