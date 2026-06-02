import path from "node:path";
import os from "node:os";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { logger } from "../utils/logger.ts";
import { REQID_TTL_MS, REQID_MAX_SIZE, REQID_FLUSH_DEBOUNCE_MS } from "./constants.ts";

export function resolveStateDir(): string {
  const override = process.env.LANGGRAPH_WECOM_STATE_DIR?.trim();
  if (override) return resolveUserPath(override);
  return path.join(os.homedir(), ".langgraph-wecom");
}

function resolveUserPath(value: string): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("~")) {
    return path.resolve(os.homedir(), trimmed.slice(1).replace(/^\/+/, ""));
  }
  return path.resolve(trimmed);
}

function getStorePath(accountId: string): string {
  return path.join(resolveStateDir(), "wecomConfig", `reqids-${accountId}.json`);
}

async function readJsonFile(filePath: string): Promise<Record<string, any>> {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error: any) {
    if (error?.code === "ENOENT") return {};
    throw error;
  }
}

async function writeJsonFileAtomically(filePath: string, value: any): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

interface ReqIdStore {
  has: (reqId: string) => Promise<boolean>;
  mark: (reqId: string) => Promise<void>;
  flush: () => Promise<void>;
  close: () => void;
}

interface ReqIdStoreOptions {
  maxSize?: number;
  ttlMs?: number;
}

export function createPersistentReqIdStore(accountId: string, options: ReqIdStoreOptions = {}): ReqIdStore {
  const maxSize = options.maxSize ?? REQID_MAX_SIZE;
  const ttlMs = options.ttlMs ?? REQID_TTL_MS;
  const storePath = getStorePath(accountId);

  const map: Map<string, number> = new Map();
  let loaded = false;
  let dirty = false;
  let flushTimer: NodeJS.Timeout | null = null;
  let closed = false;

  async function ensureLoaded(): Promise<void> {
    if (loaded) return;
    loaded = true;
    try {
      const data = await readJsonFile(storePath);
      const now = Date.now();
      for (const [key, expiresAt] of Object.entries(data)) {
        if (typeof expiresAt === "number" && expiresAt > now) {
          map.set(key, expiresAt);
        }
      }
      logger.info(`[wecom/reqid-store] Loaded ${map.size} reqId entries from ${storePath}`);
    } catch (error: any) {
      logger.warn(`[wecom/reqid-store] Failed to load reqId store: ${error.message}`);
    }
  }

  function scheduleFlush(): void {
    if (flushTimer || closed) return;
    flushTimer = setTimeout(async () => {
      flushTimer = null;
      if (!dirty || closed) return;
      try {
        await writeJsonFileAtomically(storePath, Object.fromEntries(map));
        dirty = false;
      } catch (error: any) {
        logger.error(`[wecom/reqid-store] Failed to flush reqId store: ${error.message}`);
      }
    }, REQID_FLUSH_DEBOUNCE_MS);
    if (flushTimer && typeof flushTimer.unref === "function") flushTimer.unref();
  }

  function pruneExpired(): void {
    const now = Date.now();
    for (const [key, expiresAt] of map.entries()) {
      if (expiresAt <= now) map.delete(key);
    }
    if (map.size > maxSize) {
      const sorted = [...map.entries()].sort((a, b) => a[1] - b[1]);
      const toDelete = sorted.slice(0, map.size - maxSize);
      for (const [key] of toDelete) map.delete(key);
    }
  }

  return {
    async has(reqId: string): Promise<boolean> {
      await ensureLoaded();
      const expiresAt = map.get(reqId);
      if (!expiresAt) return false;
      if (expiresAt <= Date.now()) {
        map.delete(reqId);
        return false;
      }
      return true;
    },

    async mark(reqId: string): Promise<void> {
      await ensureLoaded();
      map.set(reqId, Date.now() + ttlMs);
      pruneExpired();
      dirty = true;
      scheduleFlush();
    },

    async flush(): Promise<void> {
      if (!dirty || closed) return;
      try {
        await writeJsonFileAtomically(storePath, Object.fromEntries(map));
        dirty = false;
      } catch (error: any) {
        logger.error(`[wecom/reqid-store] Failed to flush reqId store: ${error.message}`);
      }
    },

    close(): void {
      closed = true;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
    },
  };
}
