import { describe, expect, it } from "vitest";
import { isWorking, secondsToSubmit } from "./orders";

describe("secondsToSubmit", () => {
  const now = new Date("2026-12-18T10:00:30Z");

  it("counts down to the end of the review's 60 seconds", () => {
    expect(secondsToSubmit({ passed: true, validUntil: "2026-12-18T10:01:00Z" }, now)).toBe(30);
    expect(secondsToSubmit({ passed: true, validUntil: "2026-12-18T10:00:00Z" }, now)).toBe(0);
  });

  it("is 0 for a review that did not pass", () => {
    expect(secondsToSubmit({ passed: false, validUntil: null }, now)).toBe(0);
  });
});

describe("isWorking", () => {
  it("is true for a submitted order until IBKR finishes it", () => {
    expect(isWorking({ state: "Submitted", ibOrderId: 7 })).toBe(true);
    expect(isWorking({ state: "Cancelled", ibOrderId: 7 })).toBe(false);
    expect(isWorking({ state: "reviewed", ibOrderId: null })).toBe(false);
  });
});
