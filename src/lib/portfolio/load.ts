import "server-only";
import { cache } from "react";
import {
  GatewaySessionError,
  GatewayUnreachableError,
  gatewayGet,
  gatewayPost,
} from "../ibkr/gateway";
import {
  SnapshotField,
  type RawAccount,
  type RawAuthStatus,
  type RawLedger,
  type RawOrders,
  type RawPartitionedPnl,
  type RawPosition,
  type RawSnapshot,
} from "../ibkr/types";
import { buildPortfolio, type Portfolio } from "./model";

export type PortfolioResult =
  | { state: "ok"; portfolio: Portfolio; loadedAt: Date }
  | { state: "logged-out" }
  | { state: "gateway-down" };

const STOCK_FIELDS = [SnapshotField.last, SnapshotField.dailyPnl, SnapshotField.availability];
const OPTION_FIELDS = [
  ...STOCK_FIELDS,
  SnapshotField.delta,
  SnapshotField.gamma,
  SnapshotField.theta,
  SnapshotField.vega,
  SnapshotField.impliedVolatility,
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * IBKR's first snapshot request for a contract only subscribes it and returns
 * no values, so retry briefly until each row carries data.
 */
async function snapshots(conids: number[], fields: string[]): Promise<RawSnapshot[]> {
  if (conids.length === 0) return [];
  const path = `/iserver/marketdata/snapshot?conids=${conids.join(",")}&fields=${fields.join(",")}`;
  let rows: RawSnapshot[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    rows = await gatewayGet<RawSnapshot[]>(path);
    const filled = rows.filter((r) => fields.some((f) => r[f] !== undefined)).length;
    if (filled === conids.length) break;
    await sleep(500);
  }
  return rows;
}

/** All positions, following the gateway's 100-per-page paging. */
async function allPositions(accountId: string): Promise<RawPosition[]> {
  const result: RawPosition[] = [];
  for (let page = 0; ; page++) {
    const batch = await gatewayGet<RawPosition[]>(`/portfolio/${accountId}/positions/${page}`);
    result.push(...batch);
    if (batch.length < 100) return result;
  }
}

async function loadPortfolioUncached(): Promise<PortfolioResult> {
  try {
    const status = await gatewayPost<RawAuthStatus>("/iserver/auth/status");
    if (!status.authenticated) return { state: "logged-out" };
    // Keeps the Gateway Session alive while the app is open.
    await gatewayPost("/tickle");

    // Several /iserver endpoints only work after the account list is loaded.
    await gatewayGet("/iserver/accounts");
    const [account] = await gatewayGet<RawAccount[]>("/portfolio/accounts");

    const [positions, ledger, pnl, orders] = await Promise.all([
      allPositions(account.id),
      gatewayGet<RawLedger>(`/portfolio/${account.id}/ledger`),
      gatewayGet<RawPartitionedPnl>("/iserver/account/pnl/partitioned"),
      gatewayGet<RawOrders>("/iserver/account/orders"),
    ]);

    const optionIds = positions.filter((p) => p.assetClass === "OPT").map((p) => p.conid);
    const otherIds = positions.filter((p) => p.assetClass !== "OPT").map((p) => p.conid);
    const [optionSnaps, otherSnaps] = await Promise.all([
      snapshots(optionIds, OPTION_FIELDS),
      snapshots(otherIds, STOCK_FIELDS),
    ]);

    const now = new Date();
    return {
      state: "ok",
      loadedAt: now,
      portfolio: buildPortfolio({
        account,
        positions,
        ledger,
        pnl,
        orders,
        snapshots: [...optionSnaps, ...otherSnaps],
        now,
      }),
    };
  } catch (error) {
    if (error instanceof GatewaySessionError) return { state: "logged-out" };
    if (error instanceof GatewayUnreachableError) return { state: "gateway-down" };
    throw error;
  }
}

/** Deduplicated per request: the status line and several tabs share one set of gateway calls. */
export const loadPortfolio = cache(loadPortfolioUncached);
