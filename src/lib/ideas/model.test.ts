import { describe, expect, it } from "vitest";
import {
  addEvidence,
  editIdea,
  latestEvidence,
  markOrdered,
  effectiveState,
  ideaValue,
  newIdea,
  plannedRisk,
  quantityForAmount,
  quantityForRisk,
  readinessProblems,
  transition,
  type IdeaDraft,
} from "./model";

const asml = { conid: 117902840, symbol: "ASML", name: "ASML HOLDING NV", exchange: "AEB", currency: "EUR", type: "Stock" as const };
const now = new Date("2026-11-29T10:00:00Z");
const later = new Date("2026-11-30T10:00:00Z");

const buy: IdeaDraft = {
  instrument: asml,
  side: "buy",
  reason: "Pulled back to the 50-day average after results.",
  entryLimit: 700,
  quantity: 5,
  stopLevel: 650,
  targetLevel: 800,
  actBy: null,
};
const sell: IdeaDraft = { ...buy, side: "sell", reason: "Trim after the run-up.", quantity: 3 };
const noAccount = { heldQuantity: null };
const holds = (n: number) => ({ heldQuantity: n });

describe("readinessProblems", () => {
  it("passes a complete buy", () => {
    expect(readinessProblems(buy, noAccount)).toEqual([]);
  });

  it("requires a reason, an entry limit price and whole shares", () => {
    const problems = readinessProblems({ ...buy, reason: "  ", entryLimit: null, quantity: 2.5 }, noAccount);
    expect(problems).toHaveLength(3);
  });

  it("requires a Stop Level below the entry for a buy, and a Target Level above it when set", () => {
    expect(readinessProblems({ ...buy, stopLevel: null }, noAccount)).toEqual(["Set a Stop Level: it is required for a buy."]);
    expect(readinessProblems({ ...buy, stopLevel: 700 }, noAccount)).toEqual(["The Stop Level must be below the entry limit price."]);
    expect(readinessProblems({ ...buy, targetLevel: 690 }, noAccount)).toEqual(["The Target Level must be above the entry limit price."]);
    expect(readinessProblems({ ...buy, targetLevel: null }, noAccount)).toEqual([]);
  });

  it("never lets a sell open a short", () => {
    expect(readinessProblems(sell, holds(0))[0]).toMatch(/no Position in ASML/);
    expect(readinessProblems(sell, holds(2))[0]).toMatch(/hold 2 shares/);
    expect(readinessProblems(sell, holds(3))).toEqual([]);
  });

  it("can't pass a sell while the Account can't be read", () => {
    expect(readinessProblems(sell, noAccount)[0]).toMatch(/can't be read/);
  });
});

describe("newIdea", () => {
  it("starts as a Draft with no Evidence, and drops exit levels from a sell", () => {
    const idea = newIdea(sell, "id-1", now);
    expect(idea).toMatchObject({ state: "draft", stopLevel: null, targetLevel: null, evidence: [] });
    expect(idea.history).toEqual([{ at: now.toISOString(), state: "draft" }]);
  });
});

describe("transition", () => {
  it("marks a complete Draft Ready and records the change", () => {
    const ready = transition(newIdea(buy, "id", now), "ready", noAccount, later);
    expect(ready.state).toBe("ready");
    expect(ready.history.map((h) => h.state)).toEqual(["draft", "ready"]);
  });

  it("refuses Ready while problems remain", () => {
    expect(() => transition(newIdea({ ...buy, stopLevel: null }, "id", now), "ready", noAccount, later)).toThrow(/Stop Level/);
  });

  it("drops and reopens", () => {
    const dropped = transition(newIdea(buy, "id", now), "dropped", noAccount, later);
    expect(dropped.state).toBe("dropped");
    expect(transition(dropped, "reopen", noAccount, later).state).toBe("draft");
    expect(() => transition(dropped, "ready", noAccount, later)).toThrow();
  });
});

describe("editIdea", () => {
  it("sends a Ready idea back to Draft when an edit breaks a rule", () => {
    const ready = transition(newIdea(buy, "id", now), "ready", noAccount, now);
    const edited = editIdea(ready, { ...buy, stopLevel: 720 }, noAccount, later);
    expect(edited.state).toBe("draft");
    expect(edited.stopLevel).toBe(720);
  });

  it("keeps a Ready idea Ready when the edit still passes", () => {
    const ready = transition(newIdea(buy, "id", now), "ready", noAccount, now);
    expect(editIdea(ready, { ...buy, quantity: 6 }, noAccount, later).state).toBe("ready");
  });

  it("refuses to edit a Dropped idea or change the Instrument", () => {
    const idea = newIdea(buy, "id", now);
    expect(() => editIdea(idea, { ...buy, instrument: { ...asml, conid: 1 } }, noAccount, later)).toThrow(/Instrument/);
    const dropped = transition(idea, "dropped", noAccount, later);
    expect(() => editIdea(dropped, buy, noAccount, later)).toThrow(/dropped/);
  });
});

describe("effectiveState", () => {
  it("shows an open idea as Expired after its act-by date, but not on the day itself", () => {
    const idea = newIdea({ ...buy, actBy: "2026-12-01" }, "id", now);
    expect(effectiveState(idea, "2026-12-01")).toBe("draft");
    expect(effectiveState(idea, "2026-12-02")).toBe("expired");
    expect(effectiveState(transition(idea, "dropped", noAccount, now), "2026-12-02")).toBe("dropped");
  });
});

describe("sizing", () => {
  it("buys whole shares for an amount", () => {
    expect(quantityForAmount(4000, 700)).toBe(5);
    expect(quantityForAmount(4200, 700)).toBe(6);
    expect(quantityForAmount(100, 0)).toBe(0);
  });

  it("sizes from a Planned Risk in the Base Currency", () => {
    // USD stock, 1 USD = 0.9 EUR: risk per share (100 - 95) × 0.9 = 4.5 EUR
    expect(quantityForRisk(200, 100, 95, 0.9)).toBe(44);
    expect(quantityForRisk(200, 100, 100, 0.9)).toBe(0);
  });

  it("computes Planned Risk and value in the Base Currency", () => {
    expect(plannedRisk(buy, 1)).toBe(250);
    expect(plannedRisk(sell, 1)).toBeNull();
    expect(ideaValue(buy, 1)).toBe(3500);
  });
});

describe("addEvidence", () => {
  const version = (at: string) => ({ gatheredAt: at, items: [], facts: { last: 700, atr: 12, nextEarnings: null } });

  it("keeps every version and returns the latest", () => {
    const idea = newIdea(buy, "id", now);
    expect(latestEvidence(idea)).toBeNull();
    const twice = addEvidence(addEvidence(idea, version("a"), now), version("b"), later);
    expect(twice.evidence.map((v) => v.gatheredAt)).toEqual(["a", "b"]);
    expect(latestEvidence(twice)?.gatheredAt).toBe("b");
  });

  it("freezes the Evidence of a Dropped idea", () => {
    const dropped = transition(newIdea(buy, "id", now), "dropped", noAccount, now);
    expect(() => addEvidence(dropped, version("a"), later)).toThrow(/can't be refreshed/);
  });
});

describe("markOrdered", () => {
  it("moves an open idea to Ordered and records it", () => {
    const ordered = markOrdered(transition(newIdea(buy, "id", now), "ready", noAccount, now), later);
    expect(ordered.state).toBe("ordered");
    expect(ordered.history.map((h) => h.state)).toEqual(["draft", "ready", "ordered"]);
    expect(() => markOrdered(ordered, later)).toThrow();
  });
});
