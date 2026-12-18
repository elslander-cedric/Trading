import { connection } from "next/server";
import { csvDownload } from "@/lib/export/respond";
import { executionsCsv } from "@/lib/export/transactions";

/** The Executions of a period as a CSV download: ?from=&to= or ?year=, and ?format=excel-be|standard. */
export async function GET(request: Request) {
  await connection();
  return csvDownload(request, "executions", executionsCsv);
}
