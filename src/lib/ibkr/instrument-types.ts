import "server-only";
import { gatewayGet } from "./gateway";

/**
 * IBKR reports Stocks and ETFs alike as "STK"; /trsrv/secdef tells them apart
 * ("ETF" vs "COMMON", "ADR", ...). A contract's type never changes, so results are kept.
 */
type RawSecdef = { secdef?: { conid: number; type?: string }[] };

const known = ((globalThis as { __instrumentTypes?: Map<number, string> }).__instrumentTypes ??= new Map());

export async function instrumentTypes(conids: number[]): Promise<Map<number, string>> {
  const missing = conids.filter((c) => !known.has(c));
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const raw = await gatewayGet<RawSecdef>(`/trsrv/secdef?conids=${batch.join(",")}`);
    for (const s of raw.secdef ?? []) known.set(Number(s.conid), s.type ?? "UNKNOWN");
  }
  return new Map(conids.map((c) => [c, known.get(c) ?? "UNKNOWN"]));
}
