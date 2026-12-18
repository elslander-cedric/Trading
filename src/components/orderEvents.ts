"use client";

import { useEffect, useRef, useState } from "react";
import type { OrderEvents, TradingModeInfo } from "@/lib/backend/orders";

/**
 * The order events the server relays from the backend (src/app/orders/events/route.ts), shared
 * by every component on the page through one EventSource, which reconnects by itself.
 */

type Name = keyof OrderEvents | "backendDown";
type Listener = (data: unknown) => void;

const listeners = new Map<Name, Set<Listener>>();
let source: EventSource | null = null;

function subscribe(name: Name, listener: Listener): () => void {
  if (!listeners.has(name)) {
    listeners.set(name, new Set());
    source?.addEventListener(name, (e) => dispatch(name, e as MessageEvent));
  }
  listeners.get(name)!.add(listener);
  if (!source) {
    source = new EventSource("/orders/events");
    for (const n of listeners.keys()) source.addEventListener(n, (e) => dispatch(n, e as MessageEvent));
  }
  return () => {
    listeners.get(name)?.delete(listener);
  };
}

function dispatch(name: Name, e: MessageEvent) {
  let data: unknown;
  try {
    data = JSON.parse(e.data);
  } catch {
    return;
  }
  for (const l of listeners.get(name) ?? []) l(data);
}

/** Calls `listener` for each relayed event of this name while the component is mounted. */
export function useOrderEvent<K extends keyof OrderEvents>(name: K, listener: (data: OrderEvents[K]) => void) {
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  });
  useEffect(() => subscribe(name, (d) => ref.current(d as OrderEvents[K])), [name]);
}

/**
 * Trading Mode as the backend last said: the server's value at render, then every change it
 * pushes (it drops back to Read-only Mode by itself), and null while the backend is down.
 */
export function useTradingMode(initial: TradingModeInfo | null): [TradingModeInfo | null, (info: TradingModeInfo) => void] {
  const [info, setInfo] = useState(initial);
  useOrderEvent("tradingMode", setInfo);
  useEffect(() => subscribe("backendDown", () => setInfo(null)), []);
  return [info, setInfo];
}
