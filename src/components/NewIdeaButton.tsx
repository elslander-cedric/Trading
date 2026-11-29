"use client";

import { NEW_IDEA_EVENT } from "./IdeasPanel";

/** Opens the Ideas tab with a new Trade Idea for this Position's Instrument. */
export function NewIdeaButton({ conid, symbol }: { conid: number; symbol: string }) {
  return (
    <button
      className="ml-2 rounded border border-current/20 px-1.5 text-xs opacity-60 hover:opacity-100"
      title={`New Trade Idea for ${symbol}`}
      aria-label={`New Trade Idea for ${symbol}`}
      onClick={() => {
        window.dispatchEvent(new CustomEvent(NEW_IDEA_EVENT, { detail: conid }));
        window.location.hash = "ideas";
      }}
    >
      Idea
    </button>
  );
}
