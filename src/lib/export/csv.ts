/**
 * CSV text from rows of cells, in one of two dialects. Pure.
 *
 * "excel-be" is for Excel on a Belgian (nl-BE or fr-BE) system, whose list separator is ";"
 * and decimal separator ",": a file in that dialect opens by double-click with every number a
 * number. It starts with a UTF-8 byte order mark, without which Excel reads the file as
 * Windows-1252 and garbles "€" and accents. No "sep=;" line: Excel then ignores the mark.
 * "standard" is RFC 4180 (",", "."), without the mark, for Google Sheets, Numbers and scripts.
 * Both use ISO dates (YYYY-MM-DD), which Excel reads as dates in any locale, and CRLF lines.
 */

export const CSV_FORMATS = ["excel-be", "standard"] as const;
export type CsvFormat = (typeof CSV_FORMATS)[number];

/** A number is written in the dialect's decimal format; null is an empty cell. */
export type Cell = string | number | null;

const DIALECT: Record<CsvFormat, { separator: string; decimal: string; bom: string }> = {
  "excel-be": { separator: ";", decimal: ",", bom: "﻿" },
  standard: { separator: ",", decimal: ".", bom: "" },
};

/** Plain digits, no exponent and no thousands separator, so every spreadsheet reads it back exactly. */
function numberText(value: number, decimal: string): string {
  if (!Number.isFinite(value)) return "";
  let text = String(value);
  if (/e/i.test(text)) text = value.toFixed(12).replace(/\.?0+$/, "");
  if (text === "-0") text = "0";
  return decimal === "." ? text : text.replace(".", decimal);
}

/** Text a spreadsheet would run as a formula gets a leading apostrophe (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

function textCell(value: string, separator: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return safe.includes(separator) || /["\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(header: string[], rows: Cell[][], format: CsvFormat): string {
  const { separator, decimal, bom } = DIALECT[format];
  const line = (cells: Cell[]) =>
    cells
      .map((c) => (c === null ? "" : typeof c === "number" ? numberText(c, decimal) : textCell(c, separator)))
      .join(separator);
  return bom + [header, ...rows].map(line).join("\r\n") + "\r\n";
}
