import type { ComboDraft } from "../orders/combo";

/**
 * Manual orders, as the backend's order engine speaks them (docs/orders-protocol.md, ADR 0007).
 * The guards live in Java; these are the shapes of its replies and pushed events.
 */

export type TradingModeName = "read-only" | "trading";

export type TradingModeInfo = {
  mode: TradingModeName;
  since: string;
  reason: string;
  /** The Account IB Gateway is logged in to; null when not connected. */
  account: string | null;
  paperAccount: boolean;
  liveAccountAllowed: boolean;
  /** Why orders are refused on this Account (the live-account lock), or null. */
  accountLocked: string | null;
  orderValueLimit: number | null;
  limitCurrency: string | null;
  /** Limits per order currency, from orders.properties. */
  currencyLimits: Record<string, number> | null;
  /** Why there is no Order Value Limit, or null. */
  settingsProblem: string | null;
  reviewValidSeconds: number;
};

export type OrderAction = "BUY" | "SELL";
export type TimeInForce = "DAY" | "GTC";

/** One Stock, ETF or Option, or a Combo by its Legs' conIds. Market orders are refused by the guards. */
export type OrderRequest = {
  action: OrderAction;
  quantity: number;
  orderType: "LMT";
  /** Per share or contract; for a Combo per unit, positive a debit and negative a credit. */
  limitPrice: number;
  timeInForce?: TimeInForce;
  tradeIdeaId?: string;
} & ({ conId: number } | { legs: { conId: number; action: OrderAction; ratio: number }[] });

/** The Combo builder's draft as it stands, optionally with a changed limit price. */
export type ComboOrderRequest = { combo: ComboDraft; limitPrice?: number; timeInForce?: TimeInForce; tradeIdeaId?: string };

export type OrderAssessment = {
  kind: "stock buy" | "stock sell" | "long option" | "covered call" | "cash-secured put" | "combo" | null;
  description: string;
  currency: string | null;
  orderValue: number | null;
  maxLoss: number | null;
  orderValueLimit: number | null;
  limitCurrency: string | null;
  orderValueInLimit: number | null;
  maxLossInLimit: number | null;
  refusals: string[];
};

/** IBKR's What-if Check. Null fields are ones IBKR left out. */
export type WhatIf = {
  status: string | null;
  initMarginChange: number | null;
  maintMarginChange: number | null;
  equityWithLoanChange: number | null;
  initMarginAfter: number | null;
  maintMarginAfter: number | null;
  marginCurrency: string | null;
  commission: number | null;
  minCommission: number | null;
  maxCommission: number | null;
  commissionCurrency: string | null;
  warning: string | null;
};

export type OrderReview = {
  /** Pass to submitOrder; also the Order Journal id. */
  reviewId: string;
  passed: boolean;
  refusals: string[];
  account: string | null;
  description: string | null;
  assessment: OrderAssessment | null;
  whatIf: WhatIf | null;
  reviewedAt: string;
  /** After this, submitOrder refuses the review. Null when it did not pass. */
  validUntil: string | null;
};

export type OrderSubmission = { journalId: string; orderId: number; state: string };

export type WorkingOrder = {
  orderId: number;
  permId: number;
  clientId: number;
  /** The Order Journal id, for orders this app placed. */
  orderRef: string | null;
  conId: number;
  secType: string;
  symbol: string;
  localSymbol: string | null;
  currency: string;
  right: "C" | "P" | null;
  strike: number;
  multiplier: number;
  action: OrderAction;
  orderType: string;
  quantity: number;
  remaining: number;
  limitPrice: number | null;
  timeInForce: string;
  status: string;
};

export type JournalEvent = { time: string; kind: string; data: Record<string, unknown> };

export type JournalEntry = {
  schemaVersion: number;
  id: string;
  createdAt: string;
  updatedAt: string;
  account: string | null;
  tradeIdeaId: string | null;
  /** refused, what-if failed, reviewed, submitted, or IBKR's latest order status. */
  state: string;
  ticket: Record<string, unknown>;
  assessment: OrderAssessment | null;
  whatIf: WhatIf | null;
  ibOrderId: number | null;
  permId: number | null;
  clientId: number | null;
  events: JournalEvent[];
};

/** Pushed events. */
export type OrderStatusEvent = {
  journalId: string;
  orderId: number;
  permId: number;
  status: string;
  filled: number;
  remaining: number;
  avgFillPrice: number | null;
  whyHeld?: string;
};

export type ExecutionEvent = {
  journalId: string;
  execution: {
    orderId: number;
    orderRef: string | null;
    execId: string;
    time: string;
    conId: number;
    label: string;
    side: string;
    shares: number;
    price: number;
    cumulativeQuantity: number;
    averagePrice: number;
    exchange: string;
  };
};

export type CommissionEvent = { journalId: string; commission: { execId: string; commission: number | null; currency: string; realizedPnl: number | null } };

export type OrderErrorEvent = { journalId: string; orderId: number; code: number; message: string };

export type OrderEvents = {
  tradingMode: TradingModeInfo;
  orderStatus: OrderStatusEvent;
  execution: ExecutionEvent;
  commission: CommissionEvent;
  orderError: OrderErrorEvent;
};

/** Seconds left to submit a review, 0 once it has run out or when it never passed. */
export function secondsToSubmit(review: Pick<OrderReview, "passed" | "validUntil">, now: Date): number {
  if (!review.passed || !review.validUntil) return 0;
  return Math.max(0, Math.floor((Date.parse(review.validUntil) - now.getTime()) / 1000));
}

/** IBKR statuses after which an order no longer works. */
const FINISHED = new Set(["Filled", "Cancelled", "ApiCancelled", "Inactive"]);

/** Whether a journalled order may still be cancelled: submitted and not finished. */
export function isWorking(entry: Pick<JournalEntry, "state" | "ibOrderId">): boolean {
  return entry.ibOrderId !== null && !isFinished(entry.state);
}

/** Whether IBKR has finished with an order in this status: filled, cancelled or inactive. */
export function isFinished(status: string): boolean {
  return FINISHED.has(status);
}
