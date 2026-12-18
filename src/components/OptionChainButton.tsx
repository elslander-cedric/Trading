"use client";

import { OPTION_CHAIN_EVENT } from "./OptionsPanel";

/** Opens the Options tab with this Position's Option Chain. */
export function OptionChainButton({ conid, symbol }: { conid: number; symbol: string }) {
  return (
    <button
      className="ml-2 rounded border border-current/20 px-1.5 text-xs opacity-60 hover:opacity-100"
      title={`Option Chain for ${symbol}`}
      aria-label={`Option Chain for ${symbol}`}
      onClick={() => {
        window.dispatchEvent(new CustomEvent(OPTION_CHAIN_EVENT, { detail: conid }));
        window.location.hash = "options";
      }}
    >
      Chain
    </button>
  );
}
