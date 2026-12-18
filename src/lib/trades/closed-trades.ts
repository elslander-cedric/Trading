import { HISTORY_TYPES, historyTypeOf, type HistoryType } from "../history/type-pnl";

/**
 * Closed Trades from Flex executions, and statistics per Instrument Type. Pure.
 * See GLOSSARY.md: Closed Trade, Trade Return, Win Rate.
 */

type Attrs = Record<string, string | undefined>;

/** One Flex Trade row, with its day and that day's conversion rates (Base Currency per unit). */
export type Execution = { date: string; rates: Record<string, number>; row: Attrs };

export type ClosedTrade = {
  id: string;
  type: HistoryType;
  /** e.g. "LLY", or "AMZN 21 Aug 2026 200/210 C" for Options. */
  symbol: string;
  legs: number;
  currency: string;
  /** Null when the trade was opened before the history starts. */
  opened: string | null;
  closed: string;
  holdingDays: number | null;
  /** Net of commissions, in the trade's currency. */
  pnlLocal: number;
  /** In the Base Currency, at the closing day's rate. */
  pnlBase: number;
  /** See Trade Return; null when there is no basis to measure it on. */
  tradeReturn: number | null;
  endedBy: "trade" | "expiry" | "assignment" | "exercise";
  openedBeforeHistory: boolean;
  /** IBKR's ids of the Executions (ibExecID) and orders (ibOrderID) in it, in date order: how a trade finds its Trade Idea. */
  execIds: string[];
  orderIds: string[];
};

const num = (v: string | undefined) => (v === undefined || v === "" ? 0 : Number(v));
const notesOf = (row: Attrs) => new Set((row.notes ?? "").split(";").map((s) => s.trim()));
const isAssignment = (row: Attrs) => {
  const n = notesOf(row);
  return n.has("A") || n.has("Ex");
};

/** A normalised fill: price per unit in the trade's currency, commission converted to it too. */
type Fill = {
  date: string;
  quantity: number;
  price: number;
  multiplier: number;
  commission: number;
  fxToBase: number;
  row: Attrs;
};

function toFill(e: Execution, price: number): Fill {
  const { row, rates } = e;
  const currency = row.currency ?? "";
  const toBase = (c: string | undefined) => (!c || c === "EUR" ? 1 : (rates[c] ?? (c === currency ? num(row.fxRateToBase) || 1 : 1)));
  const fxToBase = toBase(currency);
  return {
    date: e.date,
    quantity: num(row.quantity),
    price,
    multiplier: num(row.multiplier) || 1,
    commission: (num(row.ibCommission) * toBase(row.ibCommissionCurrency)) / fxToBase,
    fxToBase,
    row,
  };
}

/**
 * IBKR books an assigned or exercised Option at 0 and the shares at the strike. Per the
 * Closed Trade rule, the Option closes at its intrinsic value and the shares start at
 * that day's market price (the stock row's closing price) instead. Totals are unchanged.
 */
function normalise(executions: Execution[]): Fill[] {
  const market = new Map<string, number>();
  for (const e of executions) {
    if (e.row.assetCategory === "STK" && isAssignment(e.row) && e.row.closePrice) {
      market.set(`${e.row.symbol}|${e.date}`, num(e.row.closePrice));
    }
  }
  return executions.map((e) => {
    const { row } = e;
    let price = num(row.tradePrice);
    if (isAssignment(row)) {
      if (row.assetCategory === "STK" && row.closePrice) price = num(row.closePrice);
      if (row.assetCategory === "OPT") {
        const s = market.get(`${row.underlyingSymbol}|${e.date}`);
        if (s !== undefined) price = Math.max(0, row.putCall === "P" ? num(row.strike) - s : s - num(row.strike));
      }
    }
    return toFill(e, price);
  });
}

/** A part of a fill, when one execution closes a Position and opens the opposite one. */
const part = (f: Fill, quantity: number): Fill => ({
  ...f,
  quantity,
  commission: f.quantity === 0 ? 0 : (f.commission * quantity) / f.quantity,
});

type Leg = { conid: string; fills: Fill[]; beforeHistory: boolean };

/** Splits each instrument's fills into round trips from zero back to zero. */
function roundTrips(fills: Fill[]): Leg[] {
  const done: Leg[] = [];
  const open = new Map<string, { leg: Leg; position: number }>();

  for (const f of fills) {
    const conid = f.row.conid ?? f.row.symbol ?? "?";
    const current = open.get(conid);

    if (!current) {
      if ((f.row.openCloseIndicator ?? "").includes("C")) {
        // Closes a Position opened before the history: no opening to match it with.
        done.push({ conid, fills: [f], beforeHistory: true });
        continue;
      }
      open.set(conid, { leg: { conid, fills: [f], beforeHistory: false }, position: f.quantity });
      continue;
    }

    const after = current.position + f.quantity;
    if (Math.abs(after) < 1e-9) {
      current.leg.fills.push(f);
      done.push(current.leg);
      open.delete(conid);
    } else if (Math.sign(after) !== Math.sign(current.position)) {
      current.leg.fills.push(part(f, -current.position));
      done.push(current.leg);
      open.set(conid, { leg: { conid, fills: [part(f, after)], beforeHistory: false }, position: after });
    } else {
      current.leg.fills.push(f);
      current.position = after;
    }
  }
  return done;
}

const cashFlow = (fills: Fill[]) => fills.reduce((n, f) => n - f.quantity * f.price * f.multiplier + f.commission, 0);

/** The fills that opened or added to the Position: those in the direction of the first fill. */
const openings = (fills: Fill[]) => fills.filter((f) => Math.sign(f.quantity) === Math.sign(fills[0].quantity));

/** Legs opened in one Combo execution share the first two parts of IBKR's execution ID. */
function comboKey(leg: Leg): string | null {
  const first = leg.fills[0].row;
  if (leg.beforeHistory || first.assetCategory !== "OPT") return null;
  const id = first.ibExecID?.split(".");
  if (id && id.length >= 3) return `${id[0]}.${id[1]}`;
  return `${first.underlyingSymbol}|${first.dateTime}`;
}

/** The most a set of Option Legs can lose at expiry, given what opening them cost; null if unbounded. */
function maxLoss(legs: Leg[]): number | null {
  const parts = legs.map((l) => {
    const r = l.fills[0].row;
    const q = openings(l.fills).reduce((n, f) => n + f.quantity, 0);
    return { q: q * (num(r.multiplier) || 1), strike: num(r.strike), call: r.putCall !== "P" };
  });
  const debit = legs.reduce((n, l) => n - cashFlow(openings(l.fills)), 0);
  if (parts.reduce((n, p) => n + (p.call ? p.q : 0), 0) < 0) return null; // short calls beyond cover
  const payoff = (s: number) =>
    parts.reduce((n, p) => n + p.q * Math.max(0, p.call ? s - p.strike : p.strike - s), 0) - debit;
  const worst = Math.min(payoff(0), ...parts.map((p) => payoff(p.strike)));
  return worst < 0 ? -worst : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const expiryLabel = (e: string) => `${Number(e.slice(6, 8))} ${MONTHS[Number(e.slice(4, 6)) - 1]} ${e.slice(0, 4)}`;
const strikeLabel = (s: string | undefined) => String(num(s));

function symbolOf(legs: Leg[]): string {
  const rows = legs.map((l) => l.fills[0].row);
  const first = rows[0];
  // IBKR suffixes CFD symbols with "n" (e.g. "NVDAn"); the type column already says CFD.
  if (first.assetCategory === "CFD") return (first.symbol ?? "?").trim().replace(/n$/, "");
  if (first.assetCategory !== "OPT") return (first.symbol ?? "?").trim();
  const underlying = first.underlyingSymbol ?? (first.symbol ?? "?").trim().split(/\s+/)[0];
  const sorted = [...rows].sort((a, b) => num(a.strike) - num(b.strike));
  const expiries = [...new Set(rows.map((r) => r.expiry ?? ""))].map(expiryLabel).join("/");
  const rights = new Set(rows.map((r) => r.putCall));
  const strikes =
    rights.size === 1
      ? `${sorted.map((r) => strikeLabel(r.strike)).join("/")} ${first.putCall}`
      : sorted.map((r) => `${strikeLabel(r.strike)}${r.putCall}`).join("/");
  return `${underlying} ${expiries} ${strikes}`;
}

const unique = (ids: (string | undefined)[]) => [...new Set(ids.filter((id): id is string => !!id))];

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function toClosedTrade(legs: Leg[]): ClosedTrade {
  const all = legs.flatMap((l) => l.fills).sort((a, b) => a.date.localeCompare(b.date));
  const last = all[all.length - 1];
  const first = all[0].row;
  const type = historyTypeOf(first) ?? "Stock";
  const beforeHistory = legs.some((l) => l.beforeHistory);
  const pnlLocal = beforeHistory ? legs.reduce((n, l) => n + l.fills.reduce((m, f) => m + num(f.row.fifoPnlRealized), 0), 0) : cashFlow(all);

  let basis: number | null = null;
  if (!beforeHistory) {
    if (legs.length > 1) basis = maxLoss(legs);
    else basis = Math.abs(openings(legs[0].fills).reduce((n, f) => n + f.quantity * f.price * f.multiplier, 0)) || null;
  }

  const closing = notesOf(last.row);
  const endedBy = closing.has("Ep") ? "expiry" : closing.has("A") ? "assignment" : closing.has("Ex") ? "exercise" : "trade";
  const opened = beforeHistory ? null : all[0].date;
  return {
    id: `${legs.map((l) => l.conid).join("+")}@${opened ?? "before"}-${last.date}`,
    type,
    symbol: symbolOf(legs),
    legs: legs.length,
    currency: first.currency ?? "",
    opened,
    closed: last.date,
    holdingDays: opened ? daysBetween(opened, last.date) : null,
    pnlLocal,
    pnlBase: pnlLocal * last.fxToBase,
    tradeReturn: basis ? pnlLocal / basis : null,
    endedBy,
    openedBeforeHistory: beforeHistory,
    execIds: unique(all.map((f) => f.row.ibExecID)),
    orderIds: unique(all.map((f) => f.row.ibOrderID)),
  };
}

/** Executions in date order. Currency conversions (asset category CASH) are not trades. */
export function closedTrades(executions: Execution[]): ClosedTrade[] {
  const instruments = executions.filter((e) => historyTypeOf(e.row) !== null);
  const legs = roundTrips(normalise(instruments));

  const combos = new Map<string, Leg[]>();
  const trades: ClosedTrade[] = [];
  for (const leg of legs) {
    const key = comboKey(leg);
    if (key) combos.set(key, [...(combos.get(key) ?? []), leg]);
    else trades.push(toClosedTrade([leg]));
  }
  for (const group of combos.values()) trades.push(toClosedTrade(group));
  return trades.sort((a, b) => b.closed.localeCompare(a.closed));
}

export type TradeStats = {
  type: HistoryType;
  count: number;
  wins: number;
  winRate: number;
  averageWin: number | null;
  averageLoss: number | null;
  total: number;
};

/** Statistics per type over the Closed Trades that closed in [from, to]; types without any are left out. */
export function tradeStats(trades: Pick<ClosedTrade, "type" | "pnlBase" | "closed">[], from: string, to: string): TradeStats[] {
  const inPeriod = trades.filter((t) => t.closed >= from && t.closed <= to);
  const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return HISTORY_TYPES.map((type) => {
    const ts = inPeriod.filter((t) => t.type === type).map((t) => t.pnlBase);
    const wins = ts.filter((p) => p > 0);
    return {
      type,
      count: ts.length,
      wins: wins.length,
      winRate: ts.length ? wins.length / ts.length : 0,
      averageWin: average(wins),
      averageLoss: average(ts.filter((p) => p <= 0)),
      total: ts.reduce((a, b) => a + b, 0),
    };
  }).filter((s) => s.count > 0);
}
