/**
 * A draft Combo: what the Combo builder hands to the order ticket. It is a proposal, not an
 * order. The order engine in the backend checks everything again, Max Loss and Defined Risk
 * included (ADR 0002), before anything reaches the Order Review. Types only.
 */

export type ComboAction = "BUY" | "SELL";

/** "C" for a call, "P" for a put, as IBKR writes them. */
export type OptionRight = "C" | "P";

/** One Option within the Combo, with its side and ratio. */
export type ComboLeg = {
  /** The Option's IBKR contract id. */
  conid: number;
  action: ComboAction;
  right: OptionRight;
  strike: number;
  /** YYYY-MM-DD */
  expiry: string;
  /** Contracts of this Leg per Combo: a whole number from 1. */
  ratio: number;
};

export type ComboDraft = {
  underlying: { conid: number; symbol: string; currency: string };
  /** IBKR's trading class of every Leg, e.g. "SPY". */
  tradingClass: string;
  /** Shares per contract, 100 for most equity Options. */
  multiplier: number;
  legs: ComboLeg[];
  /** How many Combos. */
  quantity: number;
  /**
   * The suggested limit price per Combo and per share, at the Legs' mid: positive is a net
   * debit (paid), negative a net credit (received). Null when a Leg has no bid or ask. The
   * order ticket may change it.
   */
  limitPrice: number | null;
  /**
   * What the Combo relies on, beyond its own Legs, to be Defined Risk: shares of the
   * Underlying held in the Account (covered calls) and cash in the Combo's currency
   * (cash-secured puts). Both 0 when the Legs cover each other.
   */
  cover: { shares: number; cash: number };
};
