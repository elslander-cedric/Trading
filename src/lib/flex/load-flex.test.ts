import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const refusal = (code: number, message: string) =>
  new Response(`<FlexStatementResponse timestamp="28 December, 2026 12:00 PM EST"><Status>Fail</Status><ErrorCode>${code}</ErrorCode><ErrorMessage>${message}</ErrorMessage></FlexStatementResponse>`);
const store = globalThis as Record<string, unknown>;
const forget = () => ["__flexReportCache", "__flexInflight", "__flexLastError", "__flexPause"].forEach((k) => delete store[k]);
const start = Date.parse("2026-12-28T12:00:00Z");
const hours = (n: number) => vi.setSystemTime(start + n * 3_600_000);

let dir: string;
beforeEach(async () => {
  forget();
  dir = await mkdtemp(path.join(os.tmpdir(), "flex-"));
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  vi.stubEnv("TRADING_CACHE_DIR", dir);
  vi.stubEnv("IBKR_FLEX_TOKEN", "secret-token");
  vi.stubEnv("IBKR_FLEX_QUERY_ID", "42");
});
afterEach(async () => {
  forget();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true });
});

async function setUp(code: number) {
  const fetch = vi.fn(async () => refusal(code, "Refused."));
  vi.stubGlobal("fetch", fetch);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  return { fetch, warn, ...(await import("./load-flex")) };
}

it("asks once for the whole page, logs once, and stays quiet across restarts for six hours", async () => {
  const { fetch, warn, loadCurrentYear } = await setUp(1025);
  const results = await Promise.all(Array.from({ length: 10 }, loadCurrentYear));
  expect(results.every((r) => r.state === "error" && /1025.*waits until/.test(r.message))).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(1);

  forget(); // a restart
  hours(5);
  expect(await loadCurrentYear()).toMatchObject({ state: "error", message: expect.stringMatching(/1025.*waits until/) });
  expect(fetch).toHaveBeenCalledTimes(1);
  hours(6.2);
  await loadCurrentYear();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await readFile(path.join(dir, "flex-pause.json"), "utf8")).not.toContain("secret-token");
});

it("tries a new token at once", async () => {
  const { fetch, loadCurrentYear } = await setUp(1012);
  await loadCurrentYear();
  forget();
  vi.stubEnv("IBKR_FLEX_TOKEN", "new-token");
  await loadCurrentYear();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("retries other failures after ten minutes", async () => {
  const { fetch, loadCurrentYear } = await setUp(1018);
  expect(await loadCurrentYear()).toMatchObject({ message: expect.stringMatching(/1018.*asks again after \d\d:\d\d\.$/) });
  hours(0.1);
  await loadCurrentYear();
  expect(fetch).toHaveBeenCalledTimes(1);
  hours(0.2);
  await loadCurrentYear();
  expect(fetch).toHaveBeenCalledTimes(2);
});
