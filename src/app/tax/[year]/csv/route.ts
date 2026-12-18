import { connection } from "next/server";
import { loadHistoryDays } from "@/lib/history/load-history";
import { statementYears, yearStatement, yearStatementCsv } from "@/lib/tax/year-statement";

/** The Year Statement of one calendar year as a CSV download. */
export async function GET(_request: Request, ctx: RouteContext<"/tax/[year]/csv">) {
  await connection();
  const { year: param } = await ctx.params;
  const year = Number(param);
  const history = await loadHistoryDays();
  if (history.state !== "ok") return new Response("The Flex history is not available.", { status: 503 });
  if (!statementYears(history.days).includes(year)) return new Response(`The Flex history has no year ${param}.`, { status: 404 });

  return new Response(yearStatementCsv(yearStatement(history.days, year)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="year-statement-${year}.csv"`,
    },
  });
}
