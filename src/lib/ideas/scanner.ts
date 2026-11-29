import "server-only";
import { gatewayPost } from "../ibkr/gateway";
import { scanConids, type RawScanResult, type ScanRequest } from "./screener";

/**
 * Runs IBKR market scans. IBKR allows one scan per second, so scans are queued, and
 * results are kept for five minutes so the checklist and screener don't repeat them.
 */

const TTL_MS = 5 * 60 * 1000;
const state = ((globalThis as { __scans?: { cache: Map<string, { at: number; conids: number[] }>; queue: Promise<unknown> } }).__scans ??= {
  cache: new Map(),
  queue: Promise.resolve(),
});

export async function runScan(request: ScanRequest): Promise<number[]> {
  const key = JSON.stringify(request);
  const hit = state.cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.conids;

  const run = state.queue.then(async () => {
    const raw = await gatewayPost<RawScanResult>("/iserver/scanner/run", request);
    await new Promise((r) => setTimeout(r, 1100));
    return scanConids(raw);
  });
  state.queue = run.catch(() => undefined);
  const conids = await run;
  state.cache.set(key, { at: Date.now(), conids });
  return conids;
}
