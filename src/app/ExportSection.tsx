import { connection } from "next/server";
import { ExportPanel } from "@/components/ExportPanel";
import { loadHistoryDays } from "@/lib/history/load-history";

/**
 * CSV downloads of the Flex history (src/app/export/). On the Trades tab with both files, on the
 * Income tab with the Cash Movements only. Shows nothing while Flex is not set up or failing:
 * the tab above already says why.
 */
export async function ExportSection({ kinds }: { kinds: ("executions" | "cash-movements")[] }) {
  await connection();
  const history = await loadHistoryDays();
  if (history.state !== "ok") return null;
  const years = [...new Set(history.days.map((d) => d.date.slice(0, 4)))].sort().reverse();
  return <ExportPanel years={years} today={new Date().toISOString().slice(0, 10)} kinds={kinds} />;
}
