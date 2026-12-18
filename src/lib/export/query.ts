import { CSV_FORMATS, type CsvFormat } from "./csv";
import type { DateRange } from "./transactions";

/** The query string of an export download: `from` and `to` (ISO) or `year`, and `format`. Pure. */

export type ExportQuery = { range: DateRange; format: CsvFormat } | { error: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Without a period it is this year to date; without a format, Excel on a Belgian system. */
export function parseExportQuery(params: URLSearchParams, today: string): ExportQuery {
  const format = (params.get("format") ?? "excel-be") as CsvFormat;
  if (!CSV_FORMATS.includes(format)) return { error: `Unknown format "${format}"; use ${CSV_FORMATS.join(" or ")}.` };

  const year = params.get("year");
  if (year !== null) {
    if (!/^\d{4}$/.test(year)) return { error: "The year must be four digits." };
    return { range: { from: `${year}-01-01`, to: `${year}-12-31` }, format };
  }

  const from = params.get("from") ?? `${today.slice(0, 4)}-01-01`;
  const to = params.get("to") ?? today;
  if (!ISO.test(from) || !ISO.test(to)) return { error: "Dates must be YYYY-MM-DD." };
  if (from > to) return { error: "The start date is after the end date." };
  return { range: { from, to }, format };
}

/** e.g. "executions_2024-01-01_2024-12-31.csv"; no account ID, as the file may be shared. */
export function exportFileName(kind: string, range: DateRange): string {
  return `${kind}_${range.from}_${range.to}.csv`;
}

/** The past years in the range that the history is still fetching, so the file would miss them. */
export function pendingYearsIn(range: DateRange, pending: number[]): number[] {
  const first = Number(range.from.slice(0, 4));
  const last = Number(range.to.slice(0, 4));
  return pending.filter((y) => y >= first && y <= last).sort((a, b) => a - b);
}
