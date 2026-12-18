import "server-only";
import type { FlexDay } from "../flex/flex";
import { loadHistoryDays } from "../history/load-history";
import type { CsvFormat } from "./csv";
import { exportFileName, parseExportQuery, pendingYearsIn } from "./query";
import type { DateRange } from "./transactions";

/**
 * The Response of an export Route Handler: the CSV as a download, or a plain-text reason
 * the browser shows instead. The data is the Flex history the Trades tab uses.
 */
export async function csvDownload(
  request: Request,
  kind: string,
  build: (days: FlexDay[], range: DateRange, format: CsvFormat) => string,
): Promise<Response> {
  const text = (status: number, message: string) =>
    new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

  const query = parseExportQuery(new URL(request.url).searchParams, new Date().toISOString().slice(0, 10));
  if ("error" in query) return text(400, query.error);

  const history = await loadHistoryDays();
  if (history.state === "not-configured") return text(503, "Flex is not set up; see docs/flex-setup.md.");
  if (history.state === "error") return text(503, `The Flex history is not available: ${history.message}`);
  const pending = pendingYearsIn(query.range, history.backfill.pending);
  if (pending.length > 0) {
    return text(503, `The app is still fetching ${pending.join(", ")} from IBKR. Try again in a few minutes.`);
  }

  return new Response(build(history.days, query.range, query.format), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName(kind, query.range)}"`,
      "Cache-Control": "no-store",
    },
  });
}
