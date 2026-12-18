"use client";

import { useState, useTransition } from "react";
import { setTradingModeAction } from "@/app/orders/actions";
import type { TradingModeInfo } from "@/lib/backend/orders";
import { money } from "@/lib/format";
import { tradingModeBlockers } from "@/lib/orders/ticket";
import { useTradingMode } from "./orderEvents";

/**
 * The header's mode indicator, always visible: Read-only Mode or Trading Mode. Switching
 * Trading Mode on takes a second, deliberate click that names the Account. The backend
 * decides: it refuses when it may not start, and drops back to Read-only Mode by itself.
 */
export function TradingModeSwitch({ initial }: { initial: TradingModeInfo | null }) {
  const [info, setInfo] = useTradingMode(initial);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const trading = info?.mode === "trading";
  const blockers = info ? tradingModeBlockers(info) : ["The trading backend is not running."];

  const switchTo = (mode: "trading" | "read-only") =>
    startTransition(async () => {
      const r = await setTradingModeAction(mode);
      setConfirming(false);
      if (r.ok) {
        setInfo(r.info);
        setMessage(null);
      } else setMessage(r.message);
    });

  return (
    <div className="relative flex flex-col items-end gap-1 text-right">
      <div className="flex items-center gap-2">
        <span
          role="status"
          aria-live="polite"
          className={`rounded-full border px-3 py-1 text-xs font-medium uppercase tracking-wide ${
            trading ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300" : "border-current/20 opacity-70"
          }`}
        >
          {trading ? "Trading Mode" : "Read-only"}
          {info?.account && <span className="ml-1 normal-case opacity-70">· {info.account}{info.paperAccount ? " (paper)" : ""}</span>}
        </span>
        {trading ? (
          <button className={button} disabled={pending} onClick={() => switchTo("read-only")}>
            Back to Read-only
          </button>
        ) : (
          !confirming && (
            <button className={button} disabled={pending} onClick={() => (setMessage(null), setConfirming(true))}>
              Trading Mode…
            </button>
          )
        )}
      </div>

      {confirming && !trading && (
        <div role="dialog" aria-label="Switch to Trading Mode" className="absolute right-0 top-9 z-20 w-80 rounded-lg border border-current/20 bg-[var(--background)] p-3 text-left text-sm shadow-lg">
          {blockers.length > 0 ? (
            <>
              <p className="mb-2 font-medium">Trading Mode can&apos;t be switched on:</p>
              <ul className="mb-3 list-disc pl-5 opacity-80">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <button className={button} onClick={() => setConfirming(false)}>
                Close
              </button>
            </>
          ) : (
            <>
              <p className="mb-1 font-medium">
                Send real orders to {info!.paperAccount ? "Paper Account" : "the live Account"} {info!.account}?
              </p>
              <p className="mb-3 opacity-70">
                Until you switch back, or the IB Gateway connection changes, a passed Order Review can be submitted. Order Value Limit:{" "}
                {Object.entries(info!.currencyLimits ?? {})
                  .map(([c, v]) => money(v, c, 0))
                  .join(", ")}
                .
              </p>
              <div className="flex gap-2">
                <button className={danger} disabled={pending} onClick={() => switchTo("trading")}>
                  Switch on for {info!.account}
                </button>
                <button className={button} disabled={pending} onClick={() => setConfirming(false)}>
                  Stay read-only
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {message && <p className="max-w-80 text-xs text-rose-600">{message}</p>}
      {!trading && info && info.reason && info.reason !== "The backend started." && <p className="max-w-80 text-xs opacity-60">{info.reason}</p>}
    </div>
  );
}

const button = "rounded-md border border-current/20 px-2.5 py-1 text-xs font-medium hover:bg-current/5 disabled:opacity-40";
const danger = "rounded-md border border-amber-600 bg-amber-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40";
