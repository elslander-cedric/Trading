import type { FlexDay } from "../flex/flex";

/**
 * Keeps only the fields the app reads, so a year of daily statements stays small
 * in the local cache. Pure.
 */

type Attrs = Record<string, string | undefined>;

const INSTRUMENT = ["assetCategory", "subCategory", "symbol", "underlyingSymbol", "conid", "currency", "fxRateToBase", "multiplier", "putCall", "strike", "expiry"];
const FIELDS = {
  changeInNav: ["currency", "startingValue", "endingValue", "twr"],
  priorPeriodPositions: [...INSTRUMENT, "priorMtmPnl", "price"],
  trades: [
    ...INSTRUMENT,
    "tradeID", "ibOrderID", "ibExecID", "transactionType", "levelOfDetail", "tradeDate", "dateTime", "buySell", "quantity",
    "tradePrice", "closePrice", "mtmPnl", "fifoPnlRealized", "ibCommission", "ibCommissionCurrency", "taxes", "openCloseIndicator", "notes",
  ],
  cashTransactions: [...INSTRUMENT, "type", "amount", "dateTime", "description", "issuerCountryCode"],
  commissionDetails: [
    "tradeID", "currency", "totalCommission", "brokerExecutionCharge", "brokerClearingCharge", "thirdPartyExecutionCharge",
    "thirdPartyClearingCharge", "thirdPartyRegulatoryCharge", "regFINRATradingActivityFee", "regSection31TransactionFee", "regOther", "other",
  ],
  transactionTaxes: [...INSTRUMENT, "taxDescription", "taxAmount", "date", "tradeId"],
};

function pick(row: Attrs, keys: string[]): Attrs {
  const out: Attrs = {};
  for (const k of keys) if (row[k] !== undefined && row[k] !== "") out[k] = row[k];
  return out;
}

export function trimDay(day: FlexDay): FlexDay {
  return {
    date: day.date,
    changeInNav: day.changeInNav && pick(day.changeInNav, FIELDS.changeInNav),
    priorPeriodPositions: day.priorPeriodPositions.map((r) => pick(r, FIELDS.priorPeriodPositions)),
    trades: day.trades.map((r) => pick(r, FIELDS.trades)),
    cashTransactions: day.cashTransactions.map((r) => pick(r, FIELDS.cashTransactions)),
    ...(day.transactionTaxes && { transactionTaxes: day.transactionTaxes.map((r) => pick(r, FIELDS.transactionTaxes)) }),
    conversionRates: day.conversionRates,
    ...(day.commissionDetails && { commissionDetails: day.commissionDetails.map((r) => pick(r, FIELDS.commissionDetails)) }),
  };
}
