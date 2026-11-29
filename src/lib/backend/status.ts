/** The Java backend's view of IB Gateway, and how the app describes it. Pure. */

export type IbState = "disconnected" | "connecting" | "connected" | "lost";

export type IbStatus = {
  state: IbState;
  ibHost: string;
  ibPort: number;
  accounts: string[];
  serverVersion: number;
  since: string;
  message: string | null;
};

export type BackendStatus = { backend: "down"; reason: string } | { backend: "up"; ib: IbStatus };

export type StatusLine = { tone: "ok" | "warn" | "error"; text: string };

export function describeStatus(status: BackendStatus): StatusLine {
  if (status.backend === "down") {
    return { tone: "error", text: `The trading backend is not running (${status.reason}). Start it with scripts/start.sh.` };
  }
  const { ib } = status;
  switch (ib.state) {
    case "connected": {
      const account = ib.accounts.length > 0 ? ` · Account …${ib.accounts[0].slice(-3)}` : "";
      return { tone: "ok", text: `IB Gateway connected${account} · API ${ib.serverVersion}` };
    }
    case "lost":
      return { tone: "warn", text: `IB Gateway has lost its connection to IBKR${ib.message ? `: ${ib.message}` : ""}` };
    case "connecting":
      return { tone: "warn", text: `Connecting to IB Gateway on port ${ib.ibPort}…` };
    case "disconnected":
      return { tone: "warn", text: ib.message ?? `IB Gateway is not connected on port ${ib.ibPort}.` };
  }
}
