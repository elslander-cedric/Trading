import { connection } from "next/server";
import { OrderTicket } from "@/components/OrderTicket";
import { TradingModeSwitch } from "@/components/TradingModeSwitch";
import { tradingMode } from "@/lib/backend/client";

/** The header's Read-only / Trading Mode switch, and the page's one order ticket, both starting from the backend's current mode. */
export async function TradingModeHeader() {
  await connection();
  const mode = await tradingMode().catch(() => null);
  return (
    <>
      <TradingModeSwitch initial={mode} />
      <OrderTicket initialMode={mode} />
    </>
  );
}
