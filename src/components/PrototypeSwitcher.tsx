"use client";

// PROTOTYPE: floating variant switcher for throwaway UI prototypes. Not part of the product.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect } from "react";

type Props = {
  /** URL search param that selects the variant, e.g. "variant" or "bench". */
  param: string;
  variants: { key: string; name: string }[];
  title: string;
};

export function PrototypeSwitcher({ param, variants, title }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get(param) ?? variants[0].key;
  const index = Math.max(0, variants.findIndex((v) => v.key === current));

  const go = useCallback(
    (step: number) => {
      const next = variants[(index + step + variants.length) % variants.length];
      const params = new URLSearchParams(searchParams);
      params.set(param, next.key);
      // Keep the hash so the active tab stays selected.
      router.replace(`${pathname}?${params}${window.location.hash}`, { scroll: false });
    },
    [index, variants, searchParams, param, pathname, router],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable]")) return;
      // Charts use arrow keys while focused; leave those alone.
      if (t?.closest("svg[tabindex]")) return;
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  if (process.env.NODE_ENV === "production") return null;

  const v = variants[index];
  return (
    <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-1.5 text-sm font-medium text-white shadow-lg shadow-black/30">
      <button aria-label="Previous variant" className="rounded-full px-2.5 py-1 hover:bg-white/20" onClick={() => go(-1)}>
        ←
      </button>
      <span className="px-2 tabular-nums">
        <span className="opacity-70">PROTOTYPE · {title} ·</span> {v.key} ({v.name})
      </span>
      <button aria-label="Next variant" className="rounded-full px-2.5 py-1 hover:bg-white/20" onClick={() => go(1)}>
        →
      </button>
    </div>
  );
}
