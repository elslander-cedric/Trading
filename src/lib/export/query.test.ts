import { describe, expect, it } from "vitest";
import { exportFileName, parseExportQuery, pendingYearsIn } from "./query";

const parse = (q: string) => parseExportQuery(new URLSearchParams(q), "2026-12-18");

describe("parseExportQuery", () => {
  it("defaults to this year to date, for Excel on a Belgian system", () => {
    expect(parse("")).toEqual({ range: { from: "2026-01-01", to: "2026-12-18" }, format: "excel-be" });
  });

  it("takes a year or a date range", () => {
    expect(parse("year=2024&format=standard")).toEqual({ range: { from: "2024-01-01", to: "2024-12-31" }, format: "standard" });
    expect(parse("from=2025-03-01&to=2025-06-30")).toEqual({ range: { from: "2025-03-01", to: "2025-06-30" }, format: "excel-be" });
  });

  it("refuses malformed or reversed periods and unknown formats", () => {
    expect(parse("from=2025-3-1")).toHaveProperty("error");
    expect(parse("from=2025-06-30&to=2025-03-01")).toHaveProperty("error");
    expect(parse("year=24")).toHaveProperty("error");
    expect(parse("format=xlsx")).toHaveProperty("error");
  });
});

describe("pendingYearsIn", () => {
  it("lists the years still being fetched that the range touches", () => {
    expect(pendingYearsIn({ from: "2023-06-01", to: "2025-02-01" }, [2025, 2022, 2023])).toEqual([2023, 2025]);
    expect(pendingYearsIn({ from: "2026-01-01", to: "2026-12-18" }, [2025])).toEqual([]);
  });
});

it("names the file after its kind and period", () => {
  expect(exportFileName("executions", { from: "2024-01-01", to: "2024-12-31" })).toBe("executions_2024-01-01_2024-12-31.csv");
});
