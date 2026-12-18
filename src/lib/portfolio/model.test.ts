import { describe, expect, it } from "vitest";
import { daysToExpiry } from "./model";

const NOW = new Date("2026-11-28T10:00:00Z");

describe("daysToExpiry", () => {
  it("counts calendar days until the expiry date", () => {
    expect(daysToExpiry("20261205", NOW)).toBe(7);
  });
  it("is 0 on the expiry day", () => {
    expect(daysToExpiry("20261128", NOW)).toBe(0);
  });
});
