import { connection } from "next/server";
import { TradesPanel } from "@/components/TradesPanel";
import { loadHistoryDays } from "@/lib/history/load-history";
import { closedTrades } from "@/lib/trades/closed-trades";

/** Trades tab: Closed Trades from the Flex history. */
export async function TradesSection() {
  await connection();
  const history = await loadHistoryDays();
  const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see your trades.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;

  const trades = closedTrades(history.days.flatMap((d) => d.trades.map((row) => ({ date: d.date, rates: d.conversionRates, row }))));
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
      />
    </section>
  );
}
