import { logger } from "../utils/logger.ts";
import { AGENT_API_REQUEST_TIMEOUT_MS } from "./constants.ts";

let _undici: any = null;

async function getUndici(): Promise<any> {
  if (_undici) return _undici;
  try {
    _undici = await import("undici");
  } catch {
    _undici = null;
  }
  return _undici;
}

const proxyDispatchers: Map<string, any> = new Map();

async function getProxyDispatcher(proxyUrl: string): Promise<any> {
  const existing = proxyDispatchers.get(proxyUrl);
  if (existing) return existing;

  const undici = await getUndici();
  if (!undici?.ProxyAgent) {
    throw new Error(
      "undici is required for proxy support. Install it with: npm install undici",
    );
  }

  const created = new undici.ProxyAgent(proxyUrl);
  proxyDispatchers.set(proxyUrl, created);
  return created;
}

interface MergeSignalArgs {
  signal?: AbortSignal;
  timeoutMs?: number;
}

function mergeAbortSignal({ signal, timeoutMs }: MergeSignalArgs): AbortSignal | undefined {
  const signals: AbortSignal[] = [];
  if (signal) signals.push(signal);
  if (timeoutMs && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    signals.push(AbortSignal.timeout(timeoutMs));
  }
  if (!signals.length) return undefined;
  if (signals.length === 1) return signals[0];
  return AbortSignal.any(signals);
}

let _configProxyUrl = "";

let _proxyWarningLogged = false;

export function setConfigProxyUrl(url: string): void {
  _configProxyUrl = (url || "").trim();
}

function resolveProxyUrl(explicit?: string): string {
  if (explicit?.trim()) return explicit.trim();
  const env = (
    process.env.WECOM_EGRESS_PROXY_URL || ""
  ).trim();
  if (env) return env;
  return _configProxyUrl;
}

export async function wecomFetch(
  input: string | URL | Request,
  init?: RequestInit,
  opts?: { proxyUrl?: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<Response> {
  const proxyUrl = resolveProxyUrl(opts?.proxyUrl);
  const timeoutMs = opts?.timeoutMs ?? AGENT_API_REQUEST_TIMEOUT_MS;

  const mergedSignal = mergeAbortSignal({
    signal: opts?.signal ?? init?.signal ?? undefined,
    timeoutMs,
  });

  const requestInit: RequestInit = {
    ...(init ?? {}),
    ...(mergedSignal ? { signal: mergedSignal } : {}),
  };

  if (proxyUrl) {
    const undici = await getUndici();
    if (undici?.fetch && undici?.ProxyAgent) {
      const dispatcher = await getProxyDispatcher(proxyUrl);
      return undici.fetch(input, {
        ...requestInit,
        dispatcher,
      });
    }
    if (!_proxyWarningLogged) {
      _proxyWarningLogged = true;
      logger.error(
        "[wecom/http] Proxy configured but undici is not available — requests will go DIRECT without proxy. " +
        "Install undici (npm install undici) to enable proxy support.",
        { proxyUrl },
      );
    }
  }

  return fetch(input, requestInit);
}
