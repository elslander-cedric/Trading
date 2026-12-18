import { connection } from "next/server";
import { TradesPanel } from "@/components/TradesPanel";
import { orderJournal } from "@/lib/backend/client";
import { loadHistoryDays } from "@/lib/history/load-history";
import { listIdeas } from "@/lib/ideas/store";
import { closedTrades, type ClosedTrade } from "@/lib/trades/closed-trades";
import { ideaLinks, ideasOf } from "@/lib/trades/idea-links";
import { ExportSection } from "./ExportSection";

/** Trades tab: Closed Trades from the Flex history. */
export async function TradesSection() {
  await connection();
  const history = await loadHistoryDays();
  const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see your trades.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;

  const trades = closedTrades(history.days.flatMap((d) => d.trades.map((row) => ({ date: d.date, rates: d.conversionRates, row }))));
  const ideas = await tradeIdeas(trades);
  const { pending, error } = history.backfill;
  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Trades
        <span className="text-xs font-normal opacity-60">
          Flex data of {history.fetchedAt.toLocaleString("nl-BE")}
          {history.stale && " (refresh failed, showing the last report)"}
        </span>
      </h2>
      {pending.length > 0 && (
        <p className="mb-3 text-xs opacity-60">
          {error
            ? `Fetching earlier years failed (${error}); it will be retried.`
            : `Fetching earlier years from IBKR (${pending.join(", ")}); their trades appear here when ready.`}
        </p>
      )}
      <TradesPanel
        trades={trades}
        firstDate={history.days[0]?.date ?? new Date().toISOString().slice(0, 10)}
        today={new Date().toISOString().slice(0, 10)}
        baseCurrency="EUR"
        ideas={ideas}
      />
      <div className="mt-6">
        <ExportSection kinds={["executions", "cash-movements"]} />
      </div>
    </section>
  );
}

/**
 * The Trade Ideas behind each Closed Trade, by trade id, through the Order Journal's idea links
 * (src/lib/trades/idea-links.ts). Without the backend there are no links, and the column stays empty.
 */
async function tradeIdeas(trades: ClosedTrade[]): Promise<Record<string, { id: string; label: string }[]>> {
  const [journal, ideas] = await Promise.all([orderJournal(500).catch(() => []), listIdeas().catch(() => [])]);
  const links = ideaLinks(journal);
  if (links.byExecId.size === 0 && links.byPermId.size === 0) return {};
  const byId = new Map(ideas.map((i) => [i.id, i]));
  const out: Record<string, { id: string; label: string }[]> = {};
  for (const t of trades) {
    const found = ideasOf(t, links).map((id) => {
      const idea = byId.get(id);
      return { id, label: idea ? `${idea.side === "buy" ? "Buy" : "Sell"} idea, ${new Date(idea.createdAt).toLocaleDateString("nl-BE")}` : "A deleted idea" };
    });
    if (found.length > 0) out[t.id] = found;
  }
  return out;
}
