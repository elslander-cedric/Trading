import { connection } from "next/server";
import { OrdersPanel } from "@/components/OrdersPanel";
import { BackendDownError, openOrders, orderJournal, tradingMode } from "@/lib/backend/client";
import type { JournalEntry, TradingModeInfo, WorkingOrder } from "@/lib/backend/orders";
import { listIdeas } from "@/lib/ideas/store";

/** Orders tab: working orders with cancel, and the Order Journal (ADR 0007). */
export async function OrdersSection() {
  await connection();
  let open: WorkingOrder[] = [];
  let journal: JournalEntry[] = [];
  let mode: TradingModeInfo | null = null;
  let problem: string | null = null;
  try {
    [open, journal, mode] = await Promise.all([openOrders(), orderJournal(50), tradingMode()]);
  } catch (error) {
    problem =
      error instanceof BackendDownError
        ? "Orders need the trading backend. Start it with scripts/start.sh."
        : `The orders can't be read: ${error instanceof Error ? error.message : String(error)}`;
  }
  const ideas = Object.fromEntries(
    (await listIdeas().catch(() => [])).map((i) => [i.id, `${i.side === "buy" ? "Buy" : "Sell"} ${i.instrument.symbol}, ${new Date(i.createdAt).toLocaleDateString("nl-BE")}`]),
  );
  return <OrdersPanel open={open} journal={journal} ideas={ideas} initialMode={mode} problem={problem} />;
}
