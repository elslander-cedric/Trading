import { describe, expect, it } from "vitest";
import { applyOrders, plan, weights, type RebalanceInput } from "./rebalance";

// The prototype's example account: €13.200 in total.
const base = (): RebalanceInput => ({
  cash: 2000,
  holdings: [
    { id: 1, symbol: "WORLD", group: "ETF", price: 100, shares: 60 },
    { id: 2, symbol: "EM", group: "ETF", price: 40, shares: 50 },
    { id: 3, symbol: "TECH", group: "Stock", price: 250, shares: 8 },
    { id: 4, symbol: "PHARMA", group: "Stock", price: 120, shares: 10 },
  ],
  targets: { ETF: 60, Stock: 30, Cash: 10 },
  rules: { wholeShares: false, allowSells: false, minOrder: 0, spread: "main", main: {} },
});

const withCash = (i: RebalanceInput, cash: number) => ({ ...i, cash });

describe("plan", () => {
  it("lands exactly on target with fractional shares after a deposit", () => {
    const input = withCash(base(), 3000);
    const p = plan(input);
    expect(p.error).toBeNull();
    const w = weights(applyOrders(input, p.orders));
    expect(w.ETF).toBeCloseTo(0.6, 4);
    expect(w.Stock).toBeCloseTo(0.3, 4);
    expect(w.Cash).toBeCloseTo(0.1, 4);
  });

  it("buys each group's main holding: the largest one unless chosen", () => {
    const p = plan(withCash(base(), 3000));
    expect(p.orders.map((o) => o.symbol).sort()).toEqual(["TECH", "WORLD"]);
    const chosen = plan({ ...withCash(base(), 3000), rules: { ...base().rules, main: { Stock: 4 } } });
    expect(chosen.orders.map((o) => o.symbol)).toContain("PHARMA");
  });

  it("spreads buys over a group's holdings in proportion to their size", () => {
    const p = plan({ ...withCash(base(), 5000), rules: { ...base().rules, spread: "proportional" } });
    const world = p.orders.find((o) => o.symbol === "WORLD")!;
    const em = p.orders.find((o) => o.symbol === "EM")!;
    expect(world.value / em.value).toBeCloseTo(6000 / 2000, 2);
  });

  it("buys whole shares only, leaving the rest as cash", () => {
    const input = { ...withCash(base(), 3000), rules: { ...base().rules, wholeShares: true } };
    const p = plan(input);
    expect(p.orders.every((o) => Number.isInteger(o.shares))).toBe(true);
    expect(p.orders.find((o) => o.symbol === "WORLD")!.shares).toBe(5); // €520 wanted
    expect(applyOrders(input, p.orders).cash).toBeGreaterThan(1420);
  });

  it("drops orders below the minimum and says why", () => {
    const p = plan({ ...withCash(base(), 3000), rules: { ...base().rules, minOrder: 600 } });
    expect(p.orders.map((o) => o.symbol)).toEqual(["TECH"]);
    expect(p.skipped[0]).toMatchObject({ symbol: "WORLD", reason: expect.stringMatching(/minimum/) });
  });

  it("leaves an overweight group alone when selling is off, and scales buys to the cash available", () => {
    const rallied = { ...base(), holdings: base().holdings.map((h) => (h.group === "Stock" ? { ...h, price: h.price * 1.4 } : h)) };
    const p = plan(rallied);
    expect(p.orders.every((o) => o.side === "buy")).toBe(true);
    expect(p.notes.join(" ")).toMatch(/Selling is off/);
    expect(p.notes.join(" ")).toMatch(/scaled/);
  });

  it("sells the overweight group when selling is allowed, and uses the proceeds", () => {
    const rallied = { ...base(), holdings: base().holdings.map((h) => (h.group === "Stock" ? { ...h, price: h.price * 1.4 } : h)) };
    const input = { ...rallied, rules: { ...base().rules, allowSells: true } };
    const p = plan(input);
    expect(p.orders.some((o) => o.side === "sell" && o.symbol === "TECH")).toBe(true);
    expect(weights(applyOrders(input, p.orders)).Stock).toBeCloseTo(0.3, 3);
  });

  it("never sells more shares than are held", () => {
    const input = { ...base(), targets: { ETF: 0, Stock: 0, Cash: 100 }, rules: { ...base().rules, allowSells: true, spread: "proportional" as const } };
    const p = plan(input);
    for (const o of p.orders) expect(o.shares).toBeLessThanOrEqual(input.holdings.find((h) => h.id === o.id)!.shares);
  });

  it("explains when one share costs more than the money available for it", () => {
    const p = plan({ ...withCash(base(), 1500), rules: { ...base().rules, wholeShares: true } });
    expect(p.orders).toEqual([]);
    expect(p.skipped[0].reason).toMatch(/one share costs more/);
  });

  it("ignores gaps under €1 instead of proposing tiny trades", () => {
    const input = withCash(base(), 3000);
    const after = applyOrders(input, plan(input).orders);
    expect(plan(after).orders).toEqual([]);
    expect(plan(after).skipped).toEqual([]);
  });

  it("refuses targets that don't add up to 100%", () => {
    const p = plan({ ...base(), targets: { ETF: 60, Stock: 40, Cash: 10 } });
    expect(p.error).toMatch(/110%/);
    expect(p.orders).toEqual([]);
  });

  it("refuses to plan for a group that has no holdings to buy", () => {
    const noStocks = { ...base(), holdings: base().holdings.filter((h) => h.group === "ETF") };
    expect(plan(noStocks).notes.join(" ")).toMatch(/no Stock holdings/);
  });
});
