import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PrintButton } from "@/components/PrintButton";
import { signedMoney } from "@/lib/format";
import { HISTORY_TYPES } from "@/lib/history/type-pnl";
import { loadHistoryDays } from "@/lib/history/load-history";
import { SOURCES, statementYears, yearStatement, type YearStatement } from "@/lib/tax/year-statement";

/** The printable Year Statement of one calendar year. */
export default function Page(props: PageProps<"/tax/[year]">) {
  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-8 print:max-w-none print:px-0 print:py-0">
      <Suspense fallback={<p className="opacity-60">Loading the Flex history…</p>}>
        <Statement params={props.params} />
      </Suspense>
    </main>
  );
}

const box = "rounded-lg border border-dashed border-current/20 p-4 text-sm opacity-60";

async function Statement({ params }: { params: Promise<{ year: string }> }) {
  await connection();
  const { year: param } = await params;
  const year = Number(param);
  const history = await loadHistoryDays();
  if (history.state === "not-configured") return <p className={box}>Set up Flex (docs/flex-setup.md) to see Year Statements.</p>;
  if (history.state === "error") return <p className={box}>The history is not available: {history.message}</p>;
  const pending = history.backfill.pending.includes(year);
  if (!statementYears(history.days).includes(year)) {
    return (
      <p className={box}>
        {pending ? `IBKR is still sending ${param}; reload in a minute or two.` : `The Flex history has no year ${param}.`}{" "}
        <Link href="/#income" className="underline">
          Back to Income
        </Link>
      </p>
    );
  }

  const s = yearStatement(history.days, year);
  return <StatementView s={s} accountId={history.accountId} fetchedAt={history.fetchedAt} />;
}

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("nl-BE", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

function StatementView({ s, accountId, fetchedAt }: { s: YearStatement; accountId: string | null; fetchedAt: Date }) {
  const money = (v: number) => signedMoney(v, s.baseCurrency);
  const yearToDate = s.to !== null && s.to < `${s.year}-12-31` && s.year === new Date().getUTCFullYear();
  const fees = s.transactionTaxes.byDescription;

  return (
    <article className="space-y-8 text-sm">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Year Statement {s.year}</h1>
          <p className="mt-1 opacity-60">
            {s.from && s.to && `${longDate(s.from)} to ${longDate(s.to)}`}
            {yearToDate && " (year to date)"} · IBKR Flex, live Account{accountId && ` ${accountId}`} · amounts in {s.baseCurrency} at IBKR&apos;s
            rate of each day · Flex data of {fetchedAt.toLocaleString("nl-BE")}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <PrintButton />
          <a href={`/tax/${s.year}/csv`} className="rounded-md border border-current/20 px-3 py-1 text-sm font-medium hover:bg-current/5">
            Download CSV
          </a>
          <Link href="/#income" className="rounded-md px-3 py-1 text-sm opacity-70 hover:opacity-100">
            Back
          </Link>
        </div>
      </header>

      <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <strong>Not tax advice.</strong> These are IBKR&apos;s figures for the calendar year, gathered to help fill in a tax return. The app
        does not say what to declare or where. Check them against your LYNX Activity Statement; LYNX issues no Belgian tax certificate.
      </p>

      <section>
        <h2 className="mb-2 text-base font-semibold">Income and taxes withheld</h2>
        <FigureTable
          rows={[
            ["Dividends, gross", s.dividends.gross, SOURCES.dividends],
            ["Payments in lieu of dividends, gross", s.dividends.paymentsInLieu, SOURCES.paymentsInLieu],
            ["Foreign withholding tax on dividends", s.dividends.foreignWithholding, SOURCES.foreignWithholding],
            ["Belgian withholding tax (roerende voorheffing)", s.dividends.belgianWithholding, SOURCES.belgianWithholding],
            ["Interest received", s.interest.received, SOURCES.interestReceived],
            ["Interest paid", s.interest.paid, SOURCES.interestPaid],
            ["Withholding tax on interest", s.interest.withholding, SOURCES.interestWithholding],
          ]}
          money={money}
        />
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">Dividends by country</h2>
        {s.dividends.byCountry.length === 0 ? (
          <p className={box}>No dividends or withholding tax in {s.year}.</p>
        ) : (
          <>
            <Table
              head={["Country", "Dividends, gross", "Payments in lieu", "Withholding tax"]}
              rows={s.dividends.byCountry.map((r) => [
                r.country ?? "Not given",
                money(r.dividends),
                money(r.paymentsInLieu),
                money(r.withholding),
              ])}
            />
            <p className="mt-2 text-xs opacity-60">
              Source: {SOURCES.country}.
              {s.dividends.countryMissing &&
                " \"Not given\": Flex sent no issuerCountryCode for these rows (a CFD's payment in lieu has none) and no country in the description."}
            </p>
          </>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">Transaction taxes (TOB)</h2>
        <FigureTable
          rows={[
            ["Taxes on trades, all countries", s.transactionTaxes.onTrades, SOURCES.taxesOnTrades],
            ...(s.transactionTaxes.tob !== null ? [["Of which Belgian TOB", s.transactionTaxes.tob, SOURCES.transactionFees] as const] : []),
            ...(fees ?? []).map((r) => [r.description, r.amount, SOURCES.transactionFees] as const),
          ]}
          money={money}
        />
        <p className="mt-2 text-xs opacity-60">
          LYNX withholds the TOB at source; Flex should show it in the trades&apos; taxes, and by name in Transaction Fees.
          {fees === null &&
            " The Flex query has no Transaction Fees section, so the taxes on trades are not split by tax: they may include other countries' transaction taxes. docs/flex-setup.md says how to add it."}
        </p>
      </section>

      <section className="break-inside-avoid">
        <h2 className="mb-2 text-base font-semibold">Realized P&amp;L by Instrument Type: information only</h2>
        <p className="mb-2 text-xs opacity-60">
          As IBKR reports it (FIFO, after commissions). Shown for reference; whether any of it is taxable is not something the app decides.
        </p>
        <FigureTable
          rows={[
            ...[...HISTORY_TYPES, "Other" as const]
              .filter((l) => s.realized[l] !== 0)
              .map((l) => [l === "Other" ? "Other (currency conversions and the like)" : l, s.realized[l], SOURCES.realized] as const),
            ["Total", s.realized.total, SOURCES.realized],
          ]}
          money={money}
        />
      </section>
    </article>
  );
}

function FigureTable({ rows, money }: { rows: (readonly [string, number, string])[]; money: (v: number) => string }) {
  return <Table head={["Figure", "Amount", "Source in Flex"]} rows={rows.map(([label, value, source]) => [label, money(value), source])} sourceColumn />;
}

function Table({ head, rows, sourceColumn = false }: { head: string[]; rows: string[][]; sourceColumn?: boolean }) {
  const last = head.length - 1;
  const align = (i: number) => (i === 0 || (sourceColumn && i === last) ? "text-left" : "text-right");
  return (
    <div className="overflow-x-auto rounded-lg border border-current/10">
      <table className="w-full">
        <thead className="text-xs uppercase tracking-wide opacity-60">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium ${align(i)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-current/10">
          {rows.map((row, r) => (
            <tr key={r} className="break-inside-avoid">
              {row.map((cell, i) => (
                <td
                  key={i}
                  className={`px-3 py-2 ${align(i)} ${sourceColumn && i === last ? "text-xs opacity-60" : "whitespace-nowrap"}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
