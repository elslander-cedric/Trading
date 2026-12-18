import type { JournalEntry } from "../backend/orders";
import type { ClosedTrade } from "./closed-trades";

/**
 * Which Trade Idea a Closed Trade came from. Pure.
 *
 * An order placed from a Trade Idea carries the idea's id in its Order Journal entry, and the
 * entry collects the order's Executions as IBKR reports them. Flex reports the same Executions
 * later, with the same execution id (ibExecID), so that is the link. IBKR's perm id, which Flex
 * calls ibOrderID, links the rest of an order's fills when the journal missed one (the backend
 * was stopped while it filled, for example).
 */

export type IdeaLinks = { byExecId: Map<string, string>; byPermId: Map<string, string> };

export function ideaLinks(journal: Pick<JournalEntry, "tradeIdeaId" | "permId" | "events">[]): IdeaLinks {
  const byExecId = new Map<string, string>();
  const byPermId = new Map<string, string>();
  for (const entry of journal) {
    const idea = entry.tradeIdeaId;
    if (!idea) continue;
    if (entry.permId) byPermId.set(String(entry.permId), idea);
    for (const e of entry.events) {
      if (e.kind !== "execution") continue;
      const execId = (e.data.execution as { execId?: unknown } | undefined)?.execId;
      if (typeof execId === "string" && execId) byExecId.set(execId, idea);
    }
  }
  return { byExecId, byPermId };
}

/**
 * The Trade Ideas behind a Closed Trade, earliest fill first: usually one, the buy idea that
 * opened it, and sometimes a sell idea that reduced or closed it too.
 */
export function ideasOf(trade: Pick<ClosedTrade, "execIds" | "orderIds">, links: IdeaLinks): string[] {
  const ids = [
    ...trade.execIds.map((x) => links.byExecId.get(x)),
    ...trade.orderIds.map((x) => links.byPermId.get(x)),
  ];
  return [...new Set(ids.filter((id): id is string => !!id))];
}
