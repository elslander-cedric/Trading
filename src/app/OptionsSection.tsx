import { connection } from "next/server";
import { OptionsPanel, type CoverFacts } from "@/components/OptionsPanel";
import { loadPortfolioFromBackend } from "@/lib/portfolio/load-backend";

/** Options tab: an Underlying's Option Chain and the Combo builder. Market data only; it sends no orders. */
export async function OptionsSection() {
  await connection();
  // The Account from IB Gateway: the shares and cash that can cover short Legs.
  const result = await loadPortfolioFromBackend();
  let cover: CoverFacts | null = null;
  if (result.state === "ok") {
    const p = result.portfolio;
    cover = {
      positions: p.positions
        .filter((x) => x.kind === "stock-or-etf" && x.quantity > 0)
        .map((x) => ({ conid: x.conid, symbol: x.symbol, quantity: x.quantity, currency: x.currency }))
        .sort((a, b) => a.symbol.localeCompare(b.symbol)),
      cash: Object.fromEntries(p.cash.map((c) => [c.currency, c.balance])),
    };
  }
  return <OptionsPanel cover={cover} today={new Date().toISOString().slice(0, 10)} />;
}
