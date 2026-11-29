import { describe, expect, it } from "vitest";
import { describeStatus, type IbStatus } from "./status";

const ib: IbStatus = {
  state: "connected",
  ibHost: "127.0.0.1",
  ibPort: 4001,
  accounts: ["U7796083"],
  serverVersion: 201,
  since: "2026-11-29T12:00:00Z",
  message: null,
};

describe("describeStatus", () => {
  it("names the Account by its last digits once connected", () => {
    expect(describeStatus({ backend: "up", ib })).toEqual({ tone: "ok", text: "IB Gateway connected · Account …083 · API 201" });
  });

  it("passes on the backend's reason when IB Gateway is down", () => {
    const down = { ...ib, state: "disconnected" as const, accounts: [], message: "IB Gateway is not reachable on 127.0.0.1:4001. Is it running and logged in?" };
    expect(describeStatus({ backend: "up", ib: down })).toEqual({ tone: "warn", text: down.message });
  });

  it("says when IB Gateway lost IBKR, and when the backend itself is not running", () => {
    expect(describeStatus({ backend: "up", ib: { ...ib, state: "lost", message: "Connectivity lost" } }).text).toBe(
      "IB Gateway has lost its connection to IBKR: Connectivity lost",
    );
    expect(describeStatus({ backend: "down", reason: "can't connect to ws://127.0.0.1:4100/ws" })).toMatchObject({ tone: "error" });
  });
});
