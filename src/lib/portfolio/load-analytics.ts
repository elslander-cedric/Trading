import "server-only";
import { GatewaySessionError, GatewayUnreachableError, gatewayGet, gatewayPost } from "../ibkr/gateway";
import type { RawAccount, RawPaAllocation, RawPaPerformance } from "../ibkr/types";
import { buildAllocation, buildPerformance, type Allocation, type Performance } from "./analytics";

/**
 * IBKR allows each PortfolioAnalyst endpoint once per 15 minutes, so results are
 * cached in memory and the last good copy is served when a refresh fails.
 */
const TTL_MS = 15 * 60 * 1000;

type Cached<T> = { value: T; fetchedAt: Date };
/**
 * "offline": the gateway is down or logged out (the page banner already says so);
 * null: IBKR refused or failed this request and there is no earlier copy.
 */
export type Analytic<T> = { value: T; fetchedAt: Date; stale: boolean } | "offline" | null;

// Kept on globalThis so dev-server hot reloads don't drop the cache and trip the rate limit.
const cache = ((globalThis as { __paCache?: Map<string, Cached<unknown>> }).__paCache ??= new Map());
const inflight = new Map<string, Promise<unknown>>();

async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<Analytic<T>> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.fetchedAt.getTime() < TTL_MS) return { ...hit, stale: false };

  try {
    // Concurrent page renders share one request.
    let pending = inflight.get(key) as Promise<T> | undefined;
    if (!pending) {
      pending = fetcher().finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    const value = await pending;
    const fresh = { value, fetchedAt: new Date() };
    cache.set(key, fresh);
    return { ...fresh, stale: false };
  } catch (error) {
    console.warn(`PortfolioAnalyst ${key} refresh failed:`, error instanceof Error ? error.message : error);
    if (hit) return { ...hit, stale: true };
    return error instanceof GatewaySessionError || error instanceof GatewayUnreachableError ? "offline" : null;
  }
}

async function accountId(): Promise<string> {
  await gatewayGet("/iserver/accounts");
  const [account] = await gatewayGet<RawAccount[]>("/portfolio/accounts");
  return account.id;
}

export function loadPerformance(): Promise<Analytic<Performance | null>> {
  return cached("performance-1Y", async () => {
    const id = await accountId();
    // IBKR accepts "1Y" here; "12M" is rejected despite the API reference.
    const raw = await gatewayPost<RawPaPerformance>("/pa/performance", { acctIds: [id], period: "1Y" });
    return buildPerformance(raw);
  });
}

export function loadAllocation(): Promise<Analytic<Allocation>> {
  return cached("allocation", async () => {
    const id = await accountId();
    const raw = await gatewayPost<RawPaAllocation>("/pa/allocation", { acctIds: [id], type: "ALL" });
    return buildAllocation(raw);
  });
}
