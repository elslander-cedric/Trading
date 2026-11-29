import "server-only";
import { gatewayGet } from "./gateway";
import type { RawSnapshot } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * IBKR's first snapshot request for a contract only subscribes it and returns
 * no values, so retry briefly until each row carries data. `required` names the fields
 * that must have arrived; by default any of `fields` will do.
 */
export async function snapshots(conids: number[], fields: string[], required: string[] = fields): Promise<RawSnapshot[]> {
  if (conids.length === 0) return [];
  const path = `/iserver/marketdata/snapshot?conids=${conids.join(",")}&fields=${fields.join(",")}`;
  let rows: RawSnapshot[] = [];
  for (let attempt = 0; attempt < 4; attempt++) {
    rows = await gatewayGet<RawSnapshot[]>(path);
    const filled = rows.filter((r) => required.some((f) => r[f] !== undefined)).length;
    if (filled === conids.length) break;
    await sleep(500);
  }
  return rows;
}
