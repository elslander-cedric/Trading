import { connection } from "next/server";
import { onOrderEvent, tradingMode } from "@/lib/backend/client";
import type { OrderEvents } from "@/lib/backend/orders";

/**
 * The backend's pushed order events, relayed to the browser as Server-Sent Events: Trading
 * Mode changes and the status, Executions and IBKR errors of the orders this app placed
 * (docs/orders-protocol.md). The browser never talks to the backend itself (ADR 0005).
 *
 * The current Trading Mode is sent first and again every few seconds: asking for it keeps the
 * backend connection open (pushed events arrive only while it is), and a change missed while
 * it was down still reaches the page. When the backend can't be asked, the stream ends and the
 * browser's EventSource reconnects by itself.
 */

const NAMES: (keyof OrderEvents)[] = ["tradingMode", "orderStatus", "execution", "commission", "orderError"];
const HEARTBEAT_MS = 5_000;

export async function GET(request: Request) {
  await connection();
  const encoder = new TextEncoder();
  const stops: (() => void)[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (name: string, data: unknown) => {
        if (open) controller.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      const close = () => {
        if (!open) return;
        open = false;
        clearInterval(timer);
        for (const stop of stops) stop();
        try {
          controller.close();
        } catch {
          // Already closed by the browser going away.
        }
      };
      const heartbeat = async () => {
        try {
          send("tradingMode", await tradingMode());
        } catch (error) {
          send("backendDown", { message: error instanceof Error ? error.message : String(error) });
          close();
        }
      };
      request.signal.addEventListener("abort", close);
      for (const name of NAMES) stops.push(onOrderEvent(name, (data) => send(name, data)));
      await heartbeat();
      timer = setInterval(heartbeat, HEARTBEAT_MS);
    },
    cancel() {
      clearInterval(timer);
      for (const stop of stops) stop();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
