import "server-only";
import type { BackendScan } from "../backend/market";
import { marketScan } from "../backend/client";
import type { ScanRequest } from "./screener";

/**
 * Runs IBKR market scans through the backend, which keeps IBKR's pace of one scan a
 * second. Results are kept for five minutes so the checklist and screener don't repeat them.
 */

const TTL_MS = 5 * 60 * 1000;
const cache = ((globalThis as { __ideaScans?: Map<string, { at: number; scan: BackendScan }> }).__ideaScans ??= new Map());

export async function runScan(request: ScanRequest): Promise<BackendScan> {
  const key = JSON.stringify(request);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.scan;
  const scan = await marketScan(request);
  cache.set(key, { at: Date.now(), scan });
  return scan;
}
