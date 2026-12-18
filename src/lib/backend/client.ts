import "server-only";
import type {
  BackendBar,
  BackendInstrument,
  BackendOptionContract,
  BackendOptionParameters,
  BackendOptionQuote,
  BackendQuote,
  BackendScan,
  BackendScanRequest,
} from "./market";
import type {
  ComboOrderRequest,
  JournalEntry,
  OrderEvents,
  OrderRequest,
  OrderReview,
  OrderSubmission,
  TradingModeInfo,
  TradingModeName,
  WorkingOrder,
} from "./orders";
import type { BackendPortfolio } from "./portfolio";
import type { BackendStatus, IbStatus } from "./status";

/**
 * The Next.js server's connection to the Java backend (ADR 0005): one WebSocket on this
 * Mac, shared by every request, reconnecting by itself. The browser never talks to the
 * backend. Messages follow the backend's protocol: requests with an id get one reply;
 * events (such as "status") are pushed without one.
 */

const BACKEND_URL = process.env.BACKEND_URL ?? "ws://127.0.0.1:4100/ws";
const host = new URL(BACKEND_URL).hostname;
if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
  throw new Error(`BACKEND_URL must point at this machine (got host "${host}").`);
}

const CONNECT_TIMEOUT_MS = 2_000;
const REQUEST_TIMEOUT_MS = 15_000;

export class BackendDownError extends Error {}
export class BackendRequestError extends Error {}

type Pending = { resolve: (data: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

class BackendClient {
  private socket: WebSocket | null = null;
  private opening: Promise<WebSocket> | null = null;
  private nextId = 1;
  private pending = new Map<string, Pending>();
  /** The latest status the backend pushed, kept so a page doesn't have to ask. */
  status: IbStatus | null = null;
  /** Listeners for pushed events other than "status". */
  listeners = new Map<string, Set<(data: unknown) => void>>();

  private open(): Promise<WebSocket> {
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve(this.socket);
    if (this.opening) return this.opening;
    this.opening = new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(BACKEND_URL);
      const timer = setTimeout(() => {
        ws.close();
        reject(new BackendDownError(`no answer on ${BACKEND_URL}`));
      }, CONNECT_TIMEOUT_MS);
      ws.onopen = () => {
        clearTimeout(timer);
        this.socket = ws;
        resolve(ws);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new BackendDownError(`can't connect to ${BACKEND_URL}`));
      };
      ws.onclose = () => {
        if (this.socket === ws) this.socket = null;
        this.status = null;
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new BackendDownError("the backend closed the connection"));
          this.pending.delete(id);
        }
      };
      ws.onmessage = (event) => this.receive(String(event.data));
    }).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private receive(text: string) {
    let message: { id?: string | null; ok?: boolean; data?: unknown; error?: string; event?: string };
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (message.event === "status") {
      this.status = message.data as IbStatus;
      return;
    }
    if (typeof message.event === "string") {
      for (const listener of this.listeners.get(message.event) ?? []) listener(message.data);
      return;
    }
    if (typeof message.id !== "string") return;
    const p = this.pending.get(message.id);
    if (!p) return;
    this.pending.delete(message.id);
    clearTimeout(p.timer);
    if (message.ok) p.resolve(message.data);
    else p.reject(new BackendRequestError(message.error ?? "The backend reported an error."));
  }

  async request<T>(type: string, params?: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const ws = await this.open();
    const id = String(this.nextId++);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BackendRequestError(`The backend did not answer "${type}" in time.`));
      }, timeoutMs);
      this.pending.set(id, { resolve: (d) => resolve(d as T), reject, timer });
      ws.send(JSON.stringify({ id, type, params: params ?? {} }));
    });
  }
}

// One client per server process, kept across hot reloads in development. A client made by an
// older version of this file (before a reload changed the class) is replaced: it would lack
// newer members, such as the order event listeners. Its socket is closed first.
const cache = globalThis as { __backend?: unknown };
if (!(cache.__backend instanceof BackendClient)) {
  (cache.__backend as { socket?: WebSocket | null } | undefined)?.socket?.close();
  cache.__backend = new BackendClient();
}
const client = cache.__backend as BackendClient;

export function backendRequest<T>(type: string, params?: Record<string, unknown>): Promise<T> {
  return client.request<T>(type, params);
}

/** The backend's and IB Gateway's state, for the status line. Never throws. */
export async function backendStatus(): Promise<BackendStatus> {
  try {
    return { backend: "up", ib: await client.request<IbStatus>("status") };
  } catch (error) {
    if (error instanceof BackendDownError) return { backend: "down", reason: error.message };
    return { backend: "down", reason: error instanceof Error ? error.message : String(error) };
  }
}

// --- News (headlines only, never article bodies) ---

/** A news provider the account can read, e.g. { code: "BRFUPDN", name: "Briefing.com Analyst Actions" }. */
export type NewsProvider = { code: string; name: string };

/** One headline. `time` is ISO in UTC (null if IBKR sent none); `articleId` is IBKR's id for the article. */
export type NewsHeadline = { time: string | null; provider: string; articleId: string; headline: string };

/** Newest first. `hasMore` means IBKR had more than `max`. */
export type NewsHeadlines = { headlines: NewsHeadline[]; hasMore: boolean };

export function newsProviders(): Promise<NewsProvider[]> {
  return client.request<NewsProvider[]>("newsProviders");
}

/** Headlines for one contract from the given providers over the last `days` days. Asking for a provider the account lacks is an IBKR error (321). */
export function newsHeadlines(conid: number, providers: string[], days: number, max = 50): Promise<NewsHeadlines> {
  return client.request<NewsHeadlines>("newsHeadlines", { conid, providers, days, max });
}

/** The Account's totals, cash, Positions and open orders from IB Gateway. Throws when it can't. */
export function backendPortfolio(): Promise<BackendPortfolio> {
  return client.request<BackendPortfolio>("portfolio");
}

// --- Market data for Trade Ideas. The backend paces IBKR's limits, so a call can wait in its queue. ---

const MARKET_TIMEOUT_MS = 30_000;
const HISTORY_TIMEOUT_MS = 90_000;

/** Stocks and ETFs (and other listings) matching a ticker or company name, best first. */
export function searchContracts(query: string): Promise<BackendInstrument[]> {
  return client.request("search", { query }, MARKET_TIMEOUT_MS);
}

/** Contracts by id, in the same order; ids IBKR doesn't know are left out. At most 50. */
export function contractDetails(conIds: number[]): Promise<BackendInstrument[]> {
  return client.request("contracts", { conIds }, MARKET_TIMEOUT_MS);
}

/** One snapshot per contract, real-time when subscribed, else delayed or frozen. At most 50. */
export function marketSnapshots(conIds: number[]): Promise<BackendQuote[]> {
  return client.request("snapshots", { conIds }, MARKET_TIMEOUT_MS);
}

/** Two years of daily bars, oldest first. */
export function dailyBarsFor(conId: number): Promise<BackendBar[]> {
  return client.request("dailyBars", { conId }, HISTORY_TIMEOUT_MS);
}

/** One run of an IBKR market scan. */
export function marketScan(request: BackendScanRequest): Promise<BackendScan> {
  return client.request("scan", request, MARKET_TIMEOUT_MS);
}

// --- The Option Chain: market data only, no orders. ---

/** The most strikes one optionContracts call may ask for. */
export const MAX_CHAIN_STRIKES = 25;

/** An Underlying's trading classes, expiries and strikes (reqSecDefOptParams). */
export function optionParameters(underConId: number): Promise<BackendOptionParameters> {
  return client.request("optionParameters", { underConId }, MARKET_TIMEOUT_MS);
}

/** The calls and puts of one expiry at these strikes; strikes the expiry lacks are left out. At most 25 strikes. */
export function optionContracts(underConId: number, tradingClass: string, expiry: string, strikes: number[]): Promise<BackendOptionContract[]> {
  return client.request("optionContracts", { underConId, tradingClass, expiry, strikes }, MARKET_TIMEOUT_MS);
}

/** One snapshot per Option with IV and Greeks, real-time when subscribed, else delayed or frozen. At most 50. */
export function optionSnapshots(conIds: number[]): Promise<BackendOptionQuote[]> {
  return client.request("optionSnapshots", { conIds }, MARKET_TIMEOUT_MS);
}

// --- Orders (docs/orders-protocol.md). The guards are in the backend; these only carry requests. ---

const ORDER_TIMEOUT_MS = 30_000;

/** Read-only Mode or Trading Mode, the Account and the guards' settings. */
export function tradingMode(): Promise<TradingModeInfo> {
  return client.request("tradingMode");
}

/** Switches mode. Trading Mode is refused on a locked live Account or without an Order Value Limit. */
export function setTradingMode(mode: TradingModeName): Promise<TradingModeInfo> {
  return client.request("setTradingMode", { mode });
}

/** The guards, then IBKR's What-if Check. Allowed in Read-only Mode: nothing is transmitted. */
export function reviewOrder(order: OrderRequest | ComboOrderRequest): Promise<OrderReview> {
  return client.request("reviewOrder", order as Record<string, unknown>, ORDER_TIMEOUT_MS);
}

/** Transmits a passed review, once, in Trading Mode, within its 60 seconds. */
export function submitOrder(reviewId: string): Promise<OrderSubmission> {
  return client.request("submitOrder", { reviewId }, ORDER_TIMEOUT_MS);
}

/** Asks IBKR to cancel an order this backend placed, by its Order Journal id. Trading Mode only. */
export function cancelOrder(journalId: string): Promise<OrderSubmission> {
  return client.request("cancelOrder", { journalId });
}

/** Every order still working at IBKR, from any client. */
export function openOrders(): Promise<WorkingOrder[]> {
  return client.request("openOrders");
}

/** The Order Journal, newest first. */
export function orderJournal(max = 50): Promise<JournalEntry[]> {
  return client.request("orderJournal", { max });
}

/**
 * Calls `listener` for each pushed order event of this name. Events arrive only while the
 * connection is open, so make any request first. Returns a function that stops listening.
 */
export function onOrderEvent<K extends keyof OrderEvents>(name: K, listener: (data: OrderEvents[K]) => void): () => void {
  const set = client.listeners.get(name) ?? new Set();
  const wrapped = (data: unknown) => listener(data as OrderEvents[K]);
  set.add(wrapped);
  client.listeners.set(name, set);
  return () => set.delete(wrapped);
}
