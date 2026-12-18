import { isFinished, type OrderAction, type OrderErrorEvent, type OrderStatusEvent, type TradingModeInfo } from "../backend/orders";
import type { ComboDraft } from "./combo";

/**
 * The order ticket's arithmetic and checks, with no I/O. They help the user fill the ticket
 * in; they are not the guards. The order engine in the backend checks everything again
 * (ADR 0002, ADR 0007), and its Order Review is what counts.
 */

/** A number typed by the user: "12,5" and "12.5" both work. Null when empty or not a number. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// --- Stocks and ETFs ---

export type StockTicketInput = {
  action: OrderAction;
  quantity: number | null;
  limitPrice: number | null;
  /** Shares held now; null when the Account can't be read. */
  held: number | null;
};

/** Everything that stops the ticket from going to an Order Review. Empty means it may. */
export function stockTicketProblems({ action, quantity, limitPrice, held }: StockTicketInput, symbol: string): string[] {
  const problems: string[] = [];
  if (quantity === null || !Number.isInteger(quantity) || quantity < 1) problems.push("Set a quantity of at least 1 whole share.");
  if (limitPrice === null || !(limitPrice > 0)) problems.push("Set a limit price above 0.");
  if (action === "SELL") {
    if (held === null) problems.push("The Account can't be read, so the Position can't be checked.");
    else if (held <= 0) problems.push(`There is no Position in ${symbol} to sell. Opening a short is not allowed.`);
    else if (quantity !== null && quantity > held) problems.push(`You hold ${held} shares; a sell can only reduce the Position.`);
  }
  return problems;
}

export type OrderFigures = {
  /** In the Instrument's currency. */
  value: number;
  /** In the Base Currency; null without a rate. */
  baseValue: number | null;
  /** Share of the Net Liquidation Value; null without a rate or NLV. */
  ofNlv: number | null;
};

/** Order value (quantity × limit × multiplier), in its currency and the Base Currency, and as a share of NLV. */
export function orderFigures(quantity: number, price: number, toBase: number | null, nlv: number | null, multiplier = 1): OrderFigures {
  const value = Math.abs(quantity * price * multiplier);
  const baseValue = toBase === null ? null : value * toBase;
  return { value, baseValue, ofNlv: baseValue === null || !nlv || nlv <= 0 ? null : baseValue / nlv };
}

/** The Order Value Limit that applies to an order in `currency`, as the engine picks it (ADR 0007). */
export function limitFor(info: Pick<TradingModeInfo, "orderValueLimit" | "limitCurrency" | "currencyLimits">, currency: string): { amount: number; currency: string } | null {
  if (info.orderValueLimit === null || info.limitCurrency === null) return null;
  const own = info.currencyLimits?.[currency];
  return own !== undefined ? { amount: own, currency } : { amount: info.orderValueLimit, currency: info.limitCurrency };
}

/**
 * A warning when the limit is at or through the market, so the order may fill at once: a buy
 * at or above the ask, a sell at or below the bid. Null otherwise, or without a quote.
 */
export function marketableWarning(action: OrderAction, limit: number | null, bid: number | null, ask: number | null): string | null {
  if (limit === null || !(limit > 0)) return null;
  if (action === "BUY" && ask !== null && ask > 0 && limit >= ask) return `The limit is at or above the ask (${ask}): the order may fill at once.`;
  if (action === "SELL" && bid !== null && bid > 0 && limit <= bid) return `The limit is at or below the bid (${bid}): the order may fill at once.`;
  return null;
}

/** For a Combo: a debit above the mid, or a credit below it, may fill at once. */
export function comboMarketableWarning(price: NetPrice | null, mid: number | null): string | null {
  if (price === null || !(price.amount > 0) || mid === null) return null;
  const midPrice = defaultNetPrice({ limitPrice: mid })!;
  if (price.debit && midPrice.debit && price.amount > midPrice.amount) return `A debit above the mid (${midPrice.amount}): the order may fill at once.`;
  if (!price.debit && !midPrice.debit && price.amount < midPrice.amount) return `A credit below the mid (${midPrice.amount}): the order may fill at once.`;
  if (price.debit !== midPrice.debit) return `The mid is a ${midPrice.debit ? "debit" : "credit"} of ${midPrice.amount}, and this limit is a ${price.debit ? "debit" : "credit"}: check the side.`;
  return null;
}

// --- Trade Ideas ---

/** How far the live price is from the Idea's entry, as a fraction (0.03 is 3% above). */
export function entryDrift(live: number, entry: number): number {
  return live / entry - 1;
}

/** True when the live price is more than `thresholdPercent` away from the entry, either way. */
export function driftedFromEntry(live: number | null, entry: number | null, thresholdPercent: number): boolean {
  if (live === null || entry === null || !(live > 0) || !(entry > 0)) return false;
  return Math.abs(entryDrift(live, entry)) * 100 > thresholdPercent + 1e-9;
}

// --- Combos ---

/** A Combo's net limit price as the ticket shows it: an amount per share, and whether it is paid or received. */
export type NetPrice = { amount: number; debit: boolean };

/** The draft's suggested price (the Legs' mid), or null when a Leg had no bid or ask. */
export function defaultNetPrice(draft: Pick<ComboDraft, "limitPrice">): NetPrice | null {
  if (draft.limitPrice === null) return null;
  return { amount: Math.abs(draft.limitPrice), debit: draft.limitPrice >= 0 };
}

/** IBKR's convention for a Combo limit: positive is a debit, negative a credit. */
export function signedNetPrice({ amount, debit }: NetPrice): number {
  return debit ? amount : -amount;
}

export function comboTicketProblems(quantity: number | null, price: number | null): string[] {
  const problems: string[] = [];
  if (quantity === null || !Number.isInteger(quantity) || quantity < 1) problems.push("Set a quantity of at least 1 Combo.");
  if (price === null || !(price > 0)) problems.push("Set a net limit price above 0.");
  return problems;
}

/** One line per Combo, e.g. "AAPL 2027-01-08 330/340 C, buy 1 / sell 1". */
export function comboLabel(draft: ComboDraft): string {
  const legs = [...draft.legs].sort((a, b) => a.right.localeCompare(b.right) || a.strike - b.strike);
  const expiries = [...new Set(legs.map((l) => l.expiry))].join("/");
  const rights = new Set(legs.map((l) => l.right));
  const strikes = rights.size === 1 ? `${legs.map((l) => l.strike).join("/")} ${legs[0].right}` : legs.map((l) => `${l.strike}${l.right}`).join("/");
  if (legs.length === 1) return `${legs[0].action === "BUY" ? "Buy" : "Sell"} ${draft.underlying.symbol} ${expiries} ${strikes}`;
  return `${draft.underlying.symbol} ${expiries} ${strikes}`;
}

// --- Trading Mode ---

/** Why the engine would refuse Trading Mode now, as it says (ADR 0007). Empty when it may be switched on. */
export function tradingModeBlockers(info: TradingModeInfo): string[] {
  const reasons: string[] = [];
  if (info.account === null) reasons.push("IB Gateway is not connected.");
  if (info.accountLocked) reasons.push(info.accountLocked);
  if (info.settingsProblem) reasons.push(info.settingsProblem);
  return reasons;
}

// --- A placed order's live status, from the pushed events ---

export type LiveOrder = {
  journalId: string;
  orderId: number | null;
  /** IBKR's latest status, or "submitted" until the first one arrives. */
  status: string;
  filled: number;
  remaining: number | null;
  avgFillPrice: number | null;
  /** IBKR's errors and notices about this order, oldest first. */
  messages: { code: number; message: string }[];
};

export function newLiveOrder(journalId: string, orderId: number | null): LiveOrder {
  return { journalId, orderId, status: "submitted", filled: 0, remaining: null, avgFillPrice: null, messages: [] };
}

/** Applies one pushed event; events of other orders leave it as it is. */
export function applyOrderEvent(order: LiveOrder, event: { name: "orderStatus"; data: OrderStatusEvent } | { name: "orderError"; data: OrderErrorEvent }): LiveOrder {
  if (event.data.journalId !== order.journalId) return order;
  if (event.name === "orderError") {
    return { ...order, messages: [...order.messages, { code: event.data.code, message: event.data.message }] };
  }
  const s = event.data;
  return { ...order, orderId: s.orderId, status: s.status, filled: s.filled, remaining: s.remaining, avgFillPrice: s.avgFillPrice };
}

/** Whether the order may still be cancelled. */
export function liveOrderWorking(order: Pick<LiveOrder, "status">): boolean {
  return !isFinished(order.status);
}
