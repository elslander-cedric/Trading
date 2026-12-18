import "server-only";
import { loadHistoryDays } from "../history/load-history";
import { dayCosts, type DayCosts } from "./costs";

export type CostHistoryResult =
  | {
      state: "ok";
      days: DayCosts[];
      fetchedAt: Date;
      stale: boolean;
      backfill: { pending: number[]; error: string | null };
    }
  | { state: "not-configured" }
  | { state: "error"; message: string };

/** Each day's costs, from the same Flex history as the Performance tab. */
export async function loadCostHistory(): Promise<CostHistoryResult> {
  const history = await loadHistoryDays();
  if (history.state !== "ok") return history;
  const { days, fetchedAt, stale, backfill } = history;
  return { state: "ok", days: days.map(dayCosts), fetchedAt, stale, backfill };
}
