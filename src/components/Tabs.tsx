"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

type Tab = { id: string; label: string; content: ReactNode };

/**
 * Accessible tabs. Every panel is rendered (so server content streams in behind the
 * scenes) and only the active one is shown. The active tab lives in the URL hash so a
 * reload or a shared link opens the same tab.
 */
export function Tabs({ tabs }: { tabs: Tab[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const baseId = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.slice(1);
      if (tabs.some((t) => t.id === id)) setActive(id);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [tabs]);

  const select = (id: string, focus = false) => {
    setActive(id);
    history.replaceState(null, "", `#${id}`);
    if (focus) buttons.current[tabs.findIndex((t) => t.id === id)]?.focus();
  };

  return (
    <div>
      <div role="tablist" aria-label="Portfolio views" className="mb-6 flex gap-1 overflow-x-auto border-b border-current/10">
        {tabs.map((t, i) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              role="tab"
              id={`${baseId}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => select(t.id)}
              onKeyDown={(e) => {
                const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                select(tabs[(i + step + tabs.length) % tabs.length].id, true);
              }}
              className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)] ${
                selected ? "border-[var(--series-1)]" : "border-transparent opacity-60 hover:opacity-100"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${baseId}-panel-${t.id}`}
          aria-labelledby={`${baseId}-tab-${t.id}`}
          hidden={t.id !== active}
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}
