import type { ComboDraft, ComboLeg } from "../orders/combo";

/**
 * The Combo builder's live preview: net debit or credit, Max Loss, max gain, breakevens and
 * whether the Combo is Defined Risk. Pure and for display only: the order engine works Max
 * Loss out again in the backend, and that is the guard (ADR 0002).
 *
 * Every Leg shares one expiry, so the outcome at expiry is a straight line between strikes and
 * the extremes sit at a strike, at a price of 0, or run off to infinity above the top strike.
 */

/** A Leg with its quote, per share. */
export type PricedLeg = ComboLeg & { bid: number | null; ask: number | null };

export type ComboInput = {
  underlying: ComboDraft["underlying"];
  tradingClass: string;
  multiplier: number;
  legs: PricedLeg[];
  quantity: number;
};

/** What the Account can cover with. Null when the Account could not be read. */
export type AccountCover = {
  /** Shares of the Underlying held. */
  sharesHeld: number | null;
  /** Cash in the Combo's currency. */
  cash: number | null;
  /** The Underlying's current price: the cost of covering shares in the Max Loss. */
  underlyingPrice: number | null;
};

/** An amount, or "unlimited" when a move all the way against the Combo has no floor. */
export type Bound = number | "unlimited";

export type ComboPreview = {
  /** Per Combo and per share at the Legs' mids: positive is a net debit, negative a net credit. Null without every bid and ask. */
  netPrice: number | null;
  /** netPrice × multiplier × quantity. */
  netAmount: number | null;
  /** As a positive amount for the whole order, covering shares included. Null without prices. */
  maxLoss: Bound | null;
  maxGain: Bound | null;
  /** Underlying prices at expiry where the outcome is zero, lowest first. */
  breakevens: number[];
  definedRisk: boolean;
  /** Why the Combo may not be sent; empty when it may. */
  problems: string[];
  cover: ComboDraft["cover"];
};

const sign = (l: ComboLeg) => (l.action === "BUY" ? 1 : -1);
const cents = (x: number) => Math.round(x * 100) / 100;

function legMid(l: PricedLeg): number | null {
  if (l.bid === null || l.ask === null || l.ask < l.bid) return null;
  return (l.bid + l.ask) / 2;
}

/** Per Combo and per share at mid; positive is a debit. Null when any Leg lacks a bid or ask. */
export function netMid(legs: PricedLeg[]): number | null {
  let total = 0;
  for (const l of legs) {
    const m = legMid(l);
    if (m === null) return null;
    total += sign(l) * l.ratio * m;
  }
  return cents(total);
}

/** Why the Legs can't form one Combo, before any risk question. */
function shapeProblems(input: ComboInput): string[] {
  const problems: string[] = [];
  if (input.legs.length === 0) problems.push("Add at least one Leg.");
  if (!Number.isInteger(input.quantity) || input.quantity < 1) problems.push("The quantity must be a whole number from 1.");
  if (input.legs.some((l) => !Number.isInteger(l.ratio) || l.ratio < 1)) problems.push("Each Leg's ratio must be a whole number from 1.");
  if (new Set(input.legs.map((l) => l.expiry)).size > 1) problems.push("All Legs must share one expiry.");
  if (new Set(input.legs.map((l) => l.conid)).size < input.legs.length) problems.push("The same Option is in two Legs; change its ratio instead.");
  return problems;
}

/**
 * The short calls and puts the Legs don't cover themselves, per Combo. A long call covers
 * any short call and a long put any short put (verticals, iron condors, butterflies). What
 * is left must be covered by held shares (calls) or cash at the strike (puts).
 */
function uncovered(legs: ComboLeg[]): { calls: number; puts: number; putStrike: number } {
  const units = (right: "C" | "P", action: "BUY" | "SELL") =>
    legs.filter((l) => l.right === right && l.action === action).reduce((n, l) => n + l.ratio, 0);
  const calls = Math.max(0, units("C", "SELL") - units("C", "BUY"));
  const puts = Math.max(0, units("P", "SELL") - units("P", "BUY"));
  // Cash-secured at the highest short strike: the most a put assignment can cost.
  const putStrike = Math.max(0, ...legs.filter((l) => l.right === "P" && l.action === "SELL").map((l) => l.strike));
  return { calls, puts, putStrike };
}

export function previewCombo(input: ComboInput, account: AccountCover): ComboPreview {
  const problems = shapeProblems(input);
  const { multiplier: m, quantity: q, legs } = input;
  const size = Number.isInteger(q) && q > 0 ? q : 0;
  const open = uncovered(legs);
  const cover = { shares: open.calls * m * size, cash: cents(open.puts * open.putStrike * m * size) };

  const symbol = input.underlying.symbol;
  if (open.calls > 0) {
    if (account.sharesHeld === null) problems.push(`Short calls need ${cover.shares} shares of ${symbol} to cover them, and the Account can't be read to check.`);
    else if (account.sharesHeld < cover.shares)
      problems.push(`Naked short call: covering it needs ${cover.shares} shares of ${symbol}; the Account holds ${account.sharesHeld}.`);
  }
  if (open.puts > 0) {
    const ccy = input.underlying.currency;
    if (account.cash === null) problems.push(`Short puts need ${cover.cash} ${ccy} cash to secure them, and the Account can't be read to check.`);
    else if (account.cash < cover.cash)
      problems.push(`Naked short put: securing it needs ${cover.cash} ${ccy} cash; the Account has ${cents(account.cash)} ${ccy}.`);
  }

  const netPrice = legs.length > 0 ? netMid(legs) : null;
  const netAmount = netPrice === null ? null : cents(netPrice * m * size);
  // Shares only cover what they can cover in full; otherwise the short calls count as naked.
  const coveringShares = (account.sharesHeld ?? 0) >= cover.shares ? cover.shares : 0;
  const outcome = netPrice === null || size === 0 ? null : outcomeAtExpiry(legs, netPrice, m, size, coveringShares, account.underlyingPrice);

  return {
    netPrice,
    netAmount,
    maxLoss: outcome?.maxLoss ?? null,
    maxGain: outcome?.maxGain ?? null,
    breakevens: outcome?.breakevens ?? [],
    definedRisk: problems.length === 0,
    problems,
    cover,
  };
}

/**
 * The whole order's outcome at expiry. Covering shares count as bought at today's price, so
 * a covered call's Max Loss is the shares falling to zero, less the premium. Without that
 * price the covered part is left out.
 */
function outcomeAtExpiry(legs: ComboLeg[], netPrice: number, m: number, q: number, coverShares: number, underlyingPrice: number | null) {
  const shares = underlyingPrice === null ? 0 : coverShares;
  const value = (s: number) => {
    let perShare = -netPrice;
    for (const l of legs) perShare += sign(l) * l.ratio * (l.right === "C" ? Math.max(0, s - l.strike) : Math.max(0, l.strike - s));
    return perShare * m * q + shares * (s - (underlyingPrice ?? 0));
  };
  const points = [0, ...new Set(legs.map((l) => l.strike))].sort((a, b) => a - b);
  const values = points.map(value);
  // Above the top strike only calls and shares still move.
  const slope = legs.filter((l) => l.right === "C").reduce((n, l) => n + sign(l) * l.ratio, 0) * m * q + shares;

  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const maxLoss: Bound = slope < 0 ? "unlimited" : cents(Math.max(0, -lowest));
  const maxGain: Bound = slope > 0 ? "unlimited" : cents(Math.max(0, highest));

  const breakevens: number[] = [];
  const add = (x: number) => {
    const r = cents(x);
    if (r > 0 && !breakevens.includes(r)) breakevens.push(r);
  };
  for (let i = 0; i < points.length; i++) {
    if (Math.abs(values[i]) < 1e-9) {
      // Only where the line crosses zero, not along a flat stretch at zero.
      const before = i > 0 ? values[i - 1] : null;
      const after = i < points.length - 1 ? values[i + 1] : slope;
      if (before !== null && Math.sign(before) !== 0 && Math.sign(after) !== 0 && Math.sign(before) !== Math.sign(after)) add(points[i]);
      continue;
    }
    if (i < points.length - 1 && values[i] * values[i + 1] < 0) {
      add(points[i] + ((points[i + 1] - points[i]) * values[i]) / (values[i] - values[i + 1]));
    }
  }
  const last = values[values.length - 1];
  if (slope !== 0 && Math.abs(last) > 1e-9 && Math.sign(last) !== Math.sign(slope)) add(points[points.length - 1] - last / slope);
  breakevens.sort((a, b) => a - b);
  return { maxLoss, maxGain, breakevens };
}

/** The draft Combo for the order ticket, or why there can't be one. */
export function draftCombo(input: ComboInput, preview: ComboPreview): { ok: true; draft: ComboDraft } | { ok: false; problems: string[] } {
  if (!preview.definedRisk) return { ok: false, problems: preview.problems };
  return {
    ok: true,
    draft: {
      underlying: input.underlying,
      tradingClass: input.tradingClass,
      multiplier: input.multiplier,
      legs: input.legs.map(({ conid, action, right, strike, expiry, ratio }) => ({ conid, action, right, strike, expiry, ratio })),
      quantity: input.quantity,
      limitPrice: preview.netPrice,
      cover: preview.cover,
    },
  };
}
