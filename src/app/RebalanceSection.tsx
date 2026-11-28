import { connection } from "next/server";
import { RebalancePanel } from "@/components/RebalancePanel";
import { instrumentTypes } from "@/lib/ibkr/instrument-types";
import { loadPortfolio } from "@/lib/portfolio/load";
import type { Holding } from "@/lib/rebalance/rebalance";

/** Rebalance tab: turns live Positions into rebalancing inputs; the panel does the planning. */
export async function RebalanceSection() {
  await connection();
  const result = await loadPortfolio();
  if (result.state !== "ok") {
    return <p className="rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60">Needs the Gateway Session. See the banner above.</p>;
  }

  const p = result.portfolio;
  const shares = p.positions.filter((x) => x.kind === "stock-or-etf" && x.quantity > 0);
  const excluded = p.positions.filter((x) => !shares.includes(x));
  const types = await instrumentTypes(shares.map((x) => x.conid));

  const holdings: Holding[] = shares.map((x) => ({
    id: x.conid,
    symbol: x.symbol,
    group: types.get(x.conid) === "ETF" ? "ETF" : "Stock",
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
