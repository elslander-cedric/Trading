import { describe, expect, it } from "vitest";
import { periods } from "./periods";

describe("periods", () => {
  it("offers YTD, 1Y and All, then each earlier year with data, newest first", () => {
    const p = periods(["2023-01-02", "2024-06-01", "2026-03-01"], "2026-11-28");
    expect(p.map((x) => x.label)).toEqual(["YTD", "1Y", "All", "2024", "2023"]);
    expect(p[1]).toMatchObject({ from: "2025-11-28", to: "2026-11-28" });
    expect(p[2]).toMatchObject({ from: "2023-01-02", to: "2026-11-28" });
    expect(p[3]).toMatchObject({ from: "2024-01-01", to: "2024-12-31" });
  });
});
