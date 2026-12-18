"use server";

import { BackendDownError, contractDetails, marketSnapshots, optionContracts, optionParameters, optionSnapshots } from "@/lib/backend/client";
import type { BackendOptionQuote, MarketDataType } from "@/lib/backend/market";
import { CHAIN_STRIKES, chainDataType, chainRows, mid, strikesAround, type ChainRow } from "@/lib/options/chain";

/**
 * Server Actions for the Option Chain. Market data only: none of them sends anything to the
 * broker, and none can (the backend's allow-list has no order calls on this path). They can
 * be reached by any POST to the app, so every input is checked here.
 */

export type ChainUnderlying = { conid: number; symbol: string; name: string; currency: string };
export type ChainClass = { tradingClass: string; multiplier: number; expirations: string[] };

export type ChainResult =
  | { ok: true; underlying: ChainUnderlying; price: number | null; dataType: MarketDataType | null; classes: ChainClass[] }
  | { ok: false; message: string };

/** The Underlying, its price and the expiries IBKR lists for its Options. */
export async function optionChainAction(conid: unknown): Promise<ChainResult> {
  const id = Number(conid);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Not a valid Underlying." };
  try {
    const [instrument] = await contractDetails([id]);
    if (!instrument || instrument.secType !== "STK") return { ok: false, message: "Option Chains are shown for Stocks and ETFs." };
    const [params, [quote]] = await Promise.all([optionParameters(id), marketSnapshots([id])]);
    const today = new Date().toISOString().slice(0, 10);
    const classes = params.classes
      .map((c) => ({ tradingClass: c.tradingClass, multiplier: c.multiplier, expirations: c.expirations.filter((e) => e >= today) }))
      .filter((c) => c.expirations.length > 0);
    if (classes.length === 0) return { ok: false, message: `IBKR lists no Options on ${instrument.symbol}.` };
    const price = quote ? (quote.last ?? mid(quote.bid, quote.ask) ?? quote.close) : null;
    return {
      ok: true,
      underlying: { conid: id, symbol: instrument.symbol, name: instrument.name, currency: instrument.currency },
      price,
      dataType: quote?.dataType ?? null,
      classes,
    };
  } catch (error) {
    return failure(error);
  }
}

export type ExpiryResult =
  | { ok: true; rows: ChainRow[]; dataType: MarketDataType | null; underlyingPrice: number | null; loadedAt: string }
  | { ok: false; message: string };

/**
 * One expiry's calls and puts around `center` (normally the Underlying's price), with quotes,
 * IV and Greeks. `step` keeps only strikes that are a multiple of it, for wider Combos.
 */
export async function optionExpiryAction(conid: unknown, tradingClass: unknown, expiry: unknown, center: unknown, step: unknown): Promise<ExpiryResult> {
  const id = Number(conid);
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Not a valid Underlying." };
  if (typeof tradingClass !== "string" || !/^[A-Z0-9 .]{1,12}$/.test(tradingClass)) return { ok: false, message: "Not a valid trading class." };
  if (typeof expiry !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { ok: false, message: "Not a valid expiry." };
  if (typeof center !== "number" || !Number.isFinite(center) || center <= 0) return { ok: false, message: "The Underlying has no price to centre the chain on." };
  const strikeStep = typeof step === "number" && Number.isFinite(step) && step > 0 && step <= 100 ? step : null;
  try {
    const params = await optionParameters(id);
    const cls = params.classes.find((c) => c.tradingClass === tradingClass);
    if (!cls || !cls.expirations.includes(expiry)) return { ok: false, message: `IBKR lists no ${tradingClass} Options expiring ${expiry}.` };
    const strikes = strikesAround(cls.strikes, center, CHAIN_STRIKES, strikeStep);
    if (strikes.length === 0) return { ok: false, message: "No strikes at that step." };
    const contracts = await optionContracts(id, tradingClass, expiry, strikes);
    const quotes: BackendOptionQuote[] = contracts.length === 0 ? [] : await optionSnapshots(contracts.map((c) => c.conId));
    return {
      ok: true,
      rows: chainRows(contracts, quotes),
      dataType: chainDataType(quotes),
      underlyingPrice: quotes.find((q) => q.underlyingPrice !== null)?.underlyingPrice ?? null,
      loadedAt: new Date().toISOString(),
    };
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown): { ok: false; message: string } {
  if (error instanceof BackendDownError) return { ok: false, message: "The trading backend is not running. Start it with scripts/start.sh." };
  return { ok: false, message: error instanceof Error ? error.message : String(error) };
}
