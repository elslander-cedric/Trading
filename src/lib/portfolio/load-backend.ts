import "server-only";
import { cache } from "react";
import { BackendDownError, backendPortfolio } from "../backend/client";
import { buildPortfolioFromBackend, type BackendPortfolioView } from "./from-backend";

/**
 * The Portfolio from IB Gateway, through the Java backend (ADR 0005): the Account status,
 * the Overview, Positions, Ideas and Rebalance tabs. Performance and Allocation still
 * come from PortfolioAnalyst on the Client Portal gateway (load-analytics.ts).
 */
export type BackendPortfolioResult =
  | ({ state: "ok"; loadedAt: Date; accountTime: string | null } & BackendPortfolioView)
  | { state: "backend-down"; reason: string }
  | { state: "unavailable"; reason: string };

async function loadUncached(): Promise<BackendPortfolioResult> {
  try {
    const raw = await backendPortfolio();
    const now = new Date();
    return { state: "ok", loadedAt: now, accountTime: raw.updatedAt, ...buildPortfolioFromBackend(raw, now) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof BackendDownError) return { state: "backend-down", reason };
    return { state: "unavailable", reason };
  }
}

/** Deduplicated per request: the status line and the tabs share one backend call. */
export const loadPortfolioFromBackend = cache(loadUncached);
