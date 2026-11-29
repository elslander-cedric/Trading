import { connection } from "next/server";
import { backendStatus } from "@/lib/backend/client";
import { describeStatus } from "@/lib/backend/status";

const TONE = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-rose-500",
} as const;

/** One line under the Account status: the Java backend and IB Gateway (ADR 0005). */
export async function BackendStatusLine() {
  await connection();
  const line = describeStatus(await backendStatus());
  return (
    <p className="mt-1 flex items-center gap-2 text-sm opacity-60">
      <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${TONE[line.tone]}`} />
      {line.text}
    </p>
  );
}
