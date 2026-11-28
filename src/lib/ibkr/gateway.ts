import "server-only";
import { Agent, fetch } from "undici";

/**
 * The only module that talks to the IBKR Client Portal Gateway.
 *
 * The gateway runs on this Mac with a self-signed certificate, so certificate
 * checks are skipped, and only for a loopback address. The browser never talks
 * to the gateway; only the Next.js server does.
 */

const GATEWAY_URL = process.env.IBKR_GATEWAY_URL ?? "https://localhost:5055";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const gatewayHost = new URL(GATEWAY_URL).hostname;
if (!LOOPBACK_HOSTS.has(gatewayHost)) {
  throw new Error(
    `IBKR_GATEWAY_URL must point at this machine (got host "${gatewayHost}").`,
  );
}

const dispatcher = new Agent({ connect: { rejectUnauthorized: false } });

/** The URL the user opens in their browser to log in to the gateway. */
export const gatewayLoginUrl = GATEWAY_URL;

export class GatewayUnreachableError extends Error {
  constructor(cause: unknown) {
    super("The IBKR Client Portal Gateway is not running or not reachable.", {
      cause,
    });
  }
}

export class GatewaySessionError extends Error {
  constructor(status: number) {
    super(`The Gateway Session is not logged in (HTTP ${status}).`);
  }
}

export class GatewayRequestError extends Error {
  constructor(path: string, status: number, body: string) {
    super(`Gateway request ${path} failed with HTTP ${status}: ${body.slice(0, 200)}`);
  }
}

async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  let response;
  try {
    response = await fetch(`${GATEWAY_URL}/v1/api${path}`, {
      method,
      dispatcher,
      body: json,
      headers: {
        "User-Agent": "trading-app",
        ...(json !== undefined
          ? { "Content-Type": "application/json" }
          : method === "POST"
            ? // IBKR's edge rejects bodiless POSTs that don't state a length.
              { "Content-Length": "0" }
            : {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new GatewayUnreachableError(error);
  }

  if (response.status === 401 || response.status === 403) {
    throw new GatewaySessionError(response.status);
  }
  if (!response.ok) {
    throw new GatewayRequestError(path, response.status, await response.text());
  }
  const data = (await response.json()) as unknown;
  // Some endpoints (e.g. /pa/*) report failures as HTTP 200 with an error body.
  if (data && typeof data === "object" && "error" in data && "statusCode" in data) {
    const { error, statusCode } = data as { error: unknown; statusCode: unknown };
    throw new GatewayRequestError(path, Number(statusCode), String(error));
  }
  return data as T;
}

export const gatewayGet = <T>(path: string) => request<T>("GET", path);
export const gatewayPost = <T>(path: string, body?: unknown) => request<T>("POST", path, body);
