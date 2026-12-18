/** Raw response shapes from the IBKR Client Portal Gateway, limited to the fields we use. */

export type RawAuthStatus = {
  authenticated: boolean;
  connected: boolean;
  competing: boolean;
};

export type RawAccount = {
  id: string;
  currency: string;
  type: string;
  tradingType?: string;
};

export type RawPosition = {
  conid: number;
  contractDesc: string;
  assetClass: string; // "STK" | "OPT" | ...
  position: number;
  currency: string;
  mktPrice: number;
  mktValue: number;
  avgPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  multiplier: number | null;
  expiry: string | null; // "YYYYMMDD" for options
  putOrCall: "C" | "P" | null;
  strike: string | number | null;
  undConid?: number;
  /** Not converted by the gateway despite the name; do not use. */
  baseMktValue?: number;
  /** Not converted by the gateway despite the name; do not use. */
  baseUnrealizedPnl?: number;
};

export type RawLedgerEntry = {
  currency: string;
  cashbalance: number;
  netliquidationvalue: number;
  unrealizedpnl: number;
  exchangerate: number;
};

/** Keyed by currency code, plus "BASE" for totals in the Base Currency. */
export type RawLedger = Record<string, RawLedgerEntry>;

export type RawPartitionedPnl = {
  upnl: Record<string, { dpl?: number; upl?: number; nl?: number }>;
};

/** Market data snapshot row; values are strings keyed by IBKR field id. */
export type RawSnapshot = { conid: number } & Record<string, string | number | undefined>;

export type RawOrder = {
  orderId: number;
  ticker: string;
  secType: string;
  side: string;
  orderType: string;
  status: string;
  totalSize: number;
  filledQuantity: number;
  price?: string | number;
  timeInForce?: string;
  orderDesc?: string;
};

export type RawOrders = { orders?: RawOrder[] };

/** Snapshot field ids we request. */
export const SnapshotField = {
  last: "31",
  dailyPnl: "78",
  delta: "7308",
  gamma: "7309",
  theta: "7310",
  vega: "7311",
  impliedVolatility: "7633",
  availability: "6509",
} as const;
