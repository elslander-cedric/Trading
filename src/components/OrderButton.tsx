"use client";

import { openOrderTicket } from "./OrderTicket";

/** Opens the order ticket for this Position's Stock or ETF. */
export function OrderButton({ conid, symbol }: { conid: number; symbol: string }) {
  return (
    <button
      className="ml-2 rounded border border-current/20 px-1.5 text-xs opacity-60 hover:opacity-100"
      title={`Order ticket for ${symbol}`}
      aria-label={`Order ticket for ${symbol}`}
      onClick={() => openOrderTicket({ kind: "stock", conid })}
    >
      Order
    </button>
  );
}
