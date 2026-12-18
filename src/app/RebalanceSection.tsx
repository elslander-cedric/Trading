import { connection } from "next/server";
import { RebalancePanel } from "@/components/RebalancePanel";
import { loadPortfolioFromBackend } from "@/lib/portfolio/load-backend";
import type { Holding } from "@/lib/rebalance/rebalance";

/** Rebalance tab: turns the Positions from IB Gateway into rebalancing inputs; the panel does the planning. */
export async function RebalanceSection() {
  await connection();
  const result = await loadPortfolioFromBackend();
  if (result.state !== "ok") {
    const why = result.state === "backend-down" ? "The trading backend is not running." : `IB Gateway could not provide the Account: ${result.reason}`;
    return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">{why} See the line under the Account status.</p>;
  }

  const p = result.portfolio;
  const shares = p.positions.filter((x) => x.kind === "stock-or-etf" && x.quantity > 0);
  const excluded = p.positions.filter((x) => !shares.includes(x));

  const holdings: Holding[] = shares.map((x) => ({
    id: x.conid,
    symbol: x.symbol,
    group: result.stockTypes.get(x.conid) === "ETF" ? "ETF" : "Stock",
    price: x.baseMarketValue / x.quantity,
    shares: x.quantity,
  }));

  return (
    <RebalancePanel
      holdings={holdings}
      cash={p.totals.cash}
      baseCurrency={p.baseCurrency}
      excluded={excluded.map((x) => ({ symbol: x.symbol, value: x.baseMarketValue }))}
    />
  );
}
