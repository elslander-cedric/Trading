import { connection } from "next/server";
import { ResultsPanel } from "@/components/ResultsPanel";
import { loadUpcomingResults } from "@/lib/results/load";

/** Overview tab: when the companies behind Positions, Options, open Trade Ideas and followed Stocks next publish results. */
export async function ResultsSection() {
  await connection();
  const { rows, etfs, today, notes } = await loadUpcomingResults();
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">Upcoming results</h2>
      <ResultsPanel rows={rows} today={today} />
      <div className="mt-2 space-y-1 text-xs opacity-60">
        <p>
          An expected date comes from Finnhub (US) or Global Earnings API (Brussels, Amsterdam, Paris and Xetra, looked up about once a week). It
          can be wrong or still move: check the company&apos;s own calendar when the day matters. A date you enter goes first.
          {etfs > 0 && ` ${etfs === 1 ? "1 ETF is" : `${etfs} ETFs are`} left out: ETFs publish no results.`}
        </p>
        {notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
    </section>
  );
}
