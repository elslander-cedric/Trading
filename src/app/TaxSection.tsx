import Link from "next/link";
import { connection } from "next/server";
import { signedMoney } from "@/lib/format";
import { loadHistoryDays } from "@/lib/history/load-history";
import { statementYears, yearStatement } from "@/lib/tax/year-statement";

/** Income tab: one line per calendar year, each opening its printable Year Statement. */
export async function YearStatementsSection() {
  await connection();
  const history = await loadHistoryDays();
  const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see Year Statements.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;

  const statements = statementYears(history.days).map((year) => yearStatement(history.days, year));
  const { pending, error } = history.backfill;
  const eur = (v: number) => signedMoney(v, "EUR");
  return (
    <section>
      <h2 className="mb-1 text-lg font-semibold">Year Statements for the tax return</h2>
      <p className="mb-3 text-sm opacity-60">
        Per calendar year, from IBKR Flex, with the Flex source of every figure. Not tax advice: the app gathers IBKR&apos;s figures and
        says nothing about what to declare.
      </p>
      {pending.length > 0 && (
        <p className="mb-3 text-xs opacity-60">
          {error
            ? `Fetching earlier years failed (${error}); it will be retried.`
            : `Fetching earlier years from IBKR (${pending.join(", ")}); they appear here when ready.`}
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-current/10">
        <table className="w-full text-sm">
          <thead className="text-xs uppercase tracking-wide opacity-60">
            <tr>
              {["Year", "Dividends, gross", "Foreign withholding", "Belgian withholding", "Interest received", "Interest paid", "Taxes on trades", ""].map(
                (h, i) => (
                  <th key={h || "links"} className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}>
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-current/10">
            {statements.map((s) => (
              <tr key={s.year}>
                <td className="px-3 py-2">{s.year}</td>
                {[
                  s.dividends.gross + s.dividends.paymentsInLieu,
                  s.dividends.foreignWithholding,
                  s.dividends.belgianWithholding,
                  s.interest.received,
                  s.interest.paid,
                  s.transactionTaxes.onTrades,
                ].map((v, i) => (
                  <td key={i} className="whitespace-nowrap px-3 py-2 text-right">
                    {eur(v)}
                  </td>
                ))}
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <Link href={`/tax/${s.year}`} className="underline">
                    Statement
                  </Link>{" "}
                  · <a href={`/tax/${s.year}/csv`} className="underline">CSV</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs opacity-60">Dividends include payments in lieu. The statement splits them, by country too.</p>
    </section>
  );
}
