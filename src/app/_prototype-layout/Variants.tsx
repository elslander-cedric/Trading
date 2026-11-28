// PROTOTYPE: three structurally different layouts of the Portfolio page. Throwaway.
// Question: with eight sections of data, what should the page's structure be?
import { LineChart } from "@/components/LineChart";
import { money, pnlClass, signedMoney } from "@/lib/format";
import { AllocationBars, LoggedOut, PositionList, PositionTable, Stat, pct } from "./bits";
import type { PrototypeData } from "./data";
import { TabsVariant } from "./TabsVariant";

export const LAYOUT_VARIANTS = [
  { key: "A", name: "At a glance" },
  { key: "B", name: "Tabs" },
  { key: "C", name: "Cockpit" },
];

/** A: one screen answers "how am I doing?"; everything else is folded away. */
export function VariantA({ data }: { data: PrototypeData }) {
  if (data.portfolio.state !== "ok") return <LoggedOut />;
  const p = data.portfolio.portfolio;
  const c = p.baseCurrency;
  const movers = [...p.positions]
    .filter((x) => x.dailyPnl !== null)
    .sort((a, b) => Math.abs(b.dailyPnl!) - Math.abs(a.dailyPnl!))
    .slice(0, 5);
  const ytd = data.ytd.state === "ok" ? data.ytd.ytd : null;

  return (
    <div className="space-y-10">
      <section className="grid gap-8 md:grid-cols-[2fr_1fr_1fr_1fr] md:items-end">
        <Stat big label="Net liquidation value" value={money(p.totals.netLiquidation, c)} />
        <Stat label="Today" value={p.totals.dailyPnl === null ? "—" : signedMoney(p.totals.dailyPnl, c)} tone={p.totals.dailyPnl} />
        <Stat label="12 months (TWR)" value={data.performance ? pct(data.performance.totalReturn, 2, true) : "—"} tone={data.performance?.totalReturn ?? null} />
        <Stat label="Realized this year" value={ytd ? signedMoney(ytd.realized.totalBase, c) : "—"} tone={ytd?.realized.totalBase ?? null} />
      </section>

      {data.performance && (
        <LineChart
          title="Cumulative return, 12 months"
          points={data.performance.points.map((x) => ({ date: x.date, value: x.cumulativeReturn }))}
          format={{ kind: "percent" }}
          zeroLine
        />
      )}

      <section>
        <h2 className="mb-2 text-sm font-medium uppercase tracking-wide opacity-60">Biggest moves today</h2>
        <div className="flex flex-wrap gap-3">
          {movers.map((m) => (
            <div key={m.conid} className="rounded-full border border-current/15 px-4 py-2 text-sm">
              <span className="font-medium">{m.symbol}</span>{" "}
              <span className={pnlClass(m.dailyPnl)}>{signedMoney(m.dailyPnl!, m.currency)}</span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-1 grid grid-cols-[minmax(0,1fr)_7rem_6rem_6rem] gap-3 text-xs uppercase tracking-wide opacity-60">
          <span>Holdings · bar = weight</span>
          <span className="text-right">Value</span>
          <span className="text-right">Today</span>
          <span className="text-right">Unrealized</span>
        </div>
        <PositionList positions={p.positions} total={p.totals.netLiquidation} base={c} />
      </section>

      <details className="rounded-lg border border-current/10 p-4">
        <summary className="cursor-pointer font-medium">More: allocation, income, cash and orders</summary>
        <div className="mt-4 grid gap-8 md:grid-cols-3">
          {data.allocation?.map((d) => (
            <div key={d.dimension}>
              <h3 className="mb-2 text-sm font-medium">{d.dimension}</h3>
              <AllocationBars slices={d.slices} />
            </div>
          ))}
          <div>
            <h3 className="mb-2 text-sm font-medium">Cash</h3>
            {p.cash.map((x) => (
              <div key={x.currency} className="flex justify-between text-sm">
                <span>{x.currency}</span>
                <span>{money(x.balance, x.currency)}</span>
              </div>
            ))}
            <p className="mt-3 text-sm opacity-60">{p.openOrders.length} open orders</p>
          </div>
        </div>
      </details>
    </div>
  );
}

/** B: the same data split into four tabs; one job per tab. */
export function VariantB({ data }: { data: PrototypeData }) {
  if (data.portfolio.state !== "ok") return <LoggedOut />;
  return <TabsVariant data={data} />;
}

/** C: a trading-terminal cockpit: sticky summary rail on the left, dense working area on the right. */
export function VariantC({ data }: { data: PrototypeData }) {
  if (data.portfolio.state !== "ok") return <LoggedOut />;
  const p = data.portfolio.portfolio;
  const c = p.baseCurrency;
  const ytd = data.ytd.state === "ok" ? data.ytd.ytd : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="space-y-6 self-start rounded-lg border border-current/10 p-4 text-sm lg:sticky lg:top-4">
        <Stat label="Net liquidation" value={money(p.totals.netLiquidation, c)} />
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Today" value={p.totals.dailyPnl === null ? "—" : signedMoney(p.totals.dailyPnl, c)} tone={p.totals.dailyPnl} />
          <Stat label="Unrealized" value={signedMoney(p.totals.unrealizedPnl, c)} tone={p.totals.unrealizedPnl} />
          <Stat label="12 m TWR" value={data.performance ? pct(data.performance.totalReturn, 1, true) : "—"} tone={data.performance?.totalReturn ?? null} />
          <Stat label="Realized YTD" value={ytd ? signedMoney(ytd.realized.totalBase, c) : "—"} tone={ytd?.realized.totalBase ?? null} />
        </div>
        <div>
          <h3 className="mb-1 text-xs uppercase tracking-wide opacity-60">Cash</h3>
          {p.cash.map((x) => (
            <div key={x.currency} className="flex justify-between">
              <span>{x.currency}</span>
              <span>{money(x.balance, x.currency)}</span>
            </div>
          ))}
        </div>
        {data.allocation?.map((d) => (
          <div key={d.dimension}>
            <h3 className="mb-1 text-xs uppercase tracking-wide opacity-60">{d.dimension}</h3>
            <AllocationBars slices={d.slices.slice(0, 5)} />
          </div>
        ))}
        {ytd && (
          <div>
            <h3 className="mb-1 text-xs uppercase tracking-wide opacity-60">Dividends YTD</h3>
            <div className="flex justify-between">
              <span>Net</span>
              <span className={pnlClass(ytd.dividends.netBase)}>{signedMoney(ytd.dividends.netBase, c)}</span>
            </div>
          </div>
        )}
      </aside>

      <div className="min-w-0 space-y-6">
        {data.performance && (
          <div className="rounded-lg border border-current/10 p-4">
            <LineChart
              title="Account value"
              points={data.performance.points.map((x) => ({ date: x.date, value: x.accountValue }))}
              format={{ kind: "money", currency: c }}
            />
          </div>
        )}
        <div className="rounded-lg border border-current/10 p-2">
          <PositionTable positions={p.positions} base={c} />
        </div>
        <div className="rounded-lg border border-current/10 p-4 text-sm">
          <h3 className="mb-1 text-xs uppercase tracking-wide opacity-60">Open orders</h3>
          {p.openOrders.length === 0 ? <p className="opacity-60">None.</p> : p.openOrders.map((o) => <div key={o.orderId}>{o.side} {o.quantity} {o.symbol} @ {o.limitPrice ?? "MKT"}</div>)}
        </div>
      </div>
    </div>
  );
}
