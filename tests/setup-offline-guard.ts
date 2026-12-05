import net from "node:net";

export class OfflineTestNetworkGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfflineTestNetworkGuardError";
  }
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", "::ffff:127.0.0.1"]);

function isLoopbackHost(host?: string | null): boolean {
  if (!host) return false;
  return LOOPBACK_HOSTS.has(host.toLowerCase());
}

function extractFetchUrl(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

const originalFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const rawUrl = extractFetchUrl(input);
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OfflineTestNetworkGuardError(`Blocked unparseable outbound fetch URL during offline tests: ${rawUrl}`);
  }
  if (!isLoopbackHost(parsed.hostname)) {
    throw new OfflineTestNetworkGuardError(
      `Blocked external network fetch during automated tests (${parsed.hostname}): ${rawUrl}. Tests must mock model transport cleanly.`,
    );
  }
  return originalFetch(input, init);
}) as typeof globalThis.fetch;

const guardFlag = Symbol.for("scholera.offlineSocketGuardInstalled");
const proto = net.Socket.prototype as net.Socket & Record<symbol, boolean>;
if (!proto[guardFlag]) {
  const originalConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
    const first = args[0];
    let host: string | undefined;
    let isIpc = false;
    if (typeof first === "string" && !first.match(/^\d+$/)) {
      isIpc = true;
    } else if (typeof first === "object" && first !== null) {
      const opts = first as { host?: unknown; path?: unknown };
      if (typeof opts.path === "string" && opts.path.length > 0) {
        isIpc = true;
      } else if (typeof opts.host === "string") {
        host = opts.host;
      } else {
        host = "localhost";
      }
    } else if (typeof first === "number") {
      host = typeof args[1] === "string" ? args[1] : "localhost";
    }
    if (!isIpc && !isLoopbackHost(host)) {
      throw new OfflineTestNetworkGuardError(
        `Blocked non-loopback TCP socket connection during automated tests (${String(host ?? "unknown")}).`,
      );
    }
    return (originalConnect as (...a: unknown[]) => net.Socket).apply(this, args);
  } as typeof net.Socket.prototype.connect;
  proto[guardFlag] = true;
}

