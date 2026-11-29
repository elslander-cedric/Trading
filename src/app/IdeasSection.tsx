import { connection } from "next/server";
import { IdeasPanel, type AccountFacts } from "@/components/IdeasPanel";
import { dataDir, listIdeas } from "@/lib/ideas/store";
import { loadPortfolio } from "@/lib/portfolio/load";

/** Ideas tab: Trade Ideas by state, and the form to make or edit one. */
export async function IdeasSection() {
  await connection();
  let ideas;
  try {
    ideas = await listIdeas();
  } catch (error) {
    return (
      <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm">
        The Trade Ideas in {dataDir()} can&apos;t be read: {error instanceof Error ? error.message : String(error)}
      </p>
    );
  }

  const result = await loadPortfolio();
  let account: AccountFacts | null = null;
  if (result.state === "ok") {
    const p = result.portfolio;
    const toBase: Record<string, number> = { [p.baseCurrency]: 1 };
    for (const c of p.cash) if (c.exchangeRate > 0) toBase[c.currency] = c.exchangeRate;
    account = {
      baseCurrency: p.baseCurrency,
      netLiquidation: p.totals.netLiquidation,
      toBase,
      positions: p.positions
        .filter((x) => x.kind === "stock-or-etf" && x.quantity > 0)
        .map((x) => ({ conid: x.conid, symbol: x.symbol, quantity: x.quantity, currency: x.currency, price: x.marketPrice }))
        .sort((a, b) => a.symbol.localeCompare(b.symbol)),
    };
  }

  return <IdeasPanel ideas={ideas} account={account} today={new Date().toISOString().slice(0, 10)} />;
}
