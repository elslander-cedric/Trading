import { connection } from "next/server";
import { CostsSummary } from "@/components/CostsSummary";
import { loadCostHistory } from "@/lib/costs/load-costs";

/** Performance tab: what the Account paid, from the Flex history. */
export async function CostsSection() {
  await connection();
  const history = await loadCostHistory();
  const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see costs and charges.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;

  const { pending, error } = history.backfill;
  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-3 text-lg font-semibold">
        Costs &amp; charges
        <span className="text-xs font-normal opacity-60">
          Flex data of {history.fetchedAt.toLocaleString("nl-BE")}
          {history.stale && " (refresh failed, showing the last report)"}
        </span>
      </h2>
      {pending.length > 0 && (
        <p className="mb-3 text-xs opacity-60">
          {error
            ? `Fetching earlier years failed (${error}); it will be retried.`
            : `Fetching earlier years from IBKR (${pending.join(", ")}); their costs appear here when ready.`}
        </p>
      )}
      <CostsSummary days={history.days} today={new Date().toISOString().slice(0, 10)} baseCurrency="EUR" />
    </section>
  );
}
