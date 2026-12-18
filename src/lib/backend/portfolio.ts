/**
 * The backend's "portfolio" reply: the Account from IB Gateway (ADR 0005), as the Java
 * service's PortfolioSnapshot sends it. Amounts are in the Base Currency unless a field
 * says otherwise; null means IBKR has not reported the value.
 */

export type MarketDataKind = "live" | "frozen" | "delayed" | "delayed-frozen";

export type BackendOption = {
  underlying: string;
  expiry: string | null; // YYYYMMDD
  right: "C" | "P";
  strike: number;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  /** A fraction: 0.25 is 25%. */
  impliedVolatility: number | null;
};

/** Prices and amounts in the Position's own currency. */
export type BackendPosition = {
  conid: number;
  symbol: string;
  localSymbol: string | null;
  secType: string; // "STK" | "OPT" | "CFD" | ...
  /** For STK only: "ETF", "COMMON", "ADR", ...; null until IBKR has said. */
  stockType: string | null;
  currency: string;
  exchange: string | null;
  quantity: number;
  marketPrice: number;
  marketValue: number;
  /** Per share or unit, like the market price. */
  averagePrice: number;
  multiplier: number;
  unrealizedPnl: number;
  dailyPnl: number | null;
  option: BackendOption | null;
  marketData: MarketDataKind | null;
  /** IBKR's reason when it sends no market data for this Position. */
  marketDataNote: string | null;
};

export type BackendOpenOrder = {
  permId: number;
  symbol: string;
  side: string;
  type: string;
  status: string;
  quantity: number;
  filled: number;
  limitPrice: number | null;
  timeInForce: string | null;
};

export type BackendPortfolio = {
  accountId: string;
  baseCurrency: string | null;
  /** IBKR's account time, "HH:mm". */
  updatedAt: string | null;
  totals: {
    netLiquidation: number | null;
    cash: number | null;
    unrealizedPnl: number | null;
    dailyPnl: number | null;
    buyingPower: number | null;
    availableFunds: number | null;
  };
  /** Base Currency per unit of each currency. */
  exchangeRates: Record<string, number>;
  cash: { currency: string; balance: number; exchangeRate: number | null }[];
  positions: BackendPosition[];
  /** null when IBKR did not list them in time. */
  openOrders: BackendOpenOrder[] | null;
};
