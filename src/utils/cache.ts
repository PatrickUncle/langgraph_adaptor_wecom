interface TTLCacheOptions {
  ttl: number;
  checkPeriod?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TTLCache<T> {
  options: TTLCacheOptions;
  cache: Map<string, CacheEntry<T>> = new Map();
  checkPeriod: number;
  cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: TTLCacheOptions) {
    this.options = options;
    this.checkPeriod = options.checkPeriod || options.ttl;
    this.startCleanup();
  }

  set(key: string, value: T, ttl?: number): this {
    const expiresAt = Date.now() + (ttl || this.options.ttl);
    this.cache.set(key, { value, expiresAt });
    return this;
  }

  get(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) {
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  delete(key: string): boolean {
    return this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    this.cleanup();
    return this.cache.size;
  }

  cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
      }
    }
  }

  startCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, this.checkPeriod);
    if (this.cleanupTimer && typeof this.cleanupTimer.unref === "function") {
      this.cleanupTimer.unref();
    }
  }

  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
    this.cache.clear();
  }
}

export class MessageDeduplicator {
  seen = new TTLCache<boolean>({ ttl: 300000 });

  isDuplicate(msgId: string): boolean {
    if (this.seen.has(msgId)) {
      return true;
    }
    this.seen.set(msgId, true);
    return false;
  }

  markAsSeen(msgId: string): void {
    this.seen.set(msgId, true);
  }
}

const AGENT_TEXT_BYTE_LIMIT = 2000;

export function splitTextByByteLimit(text: string, limit: number = AGENT_TEXT_BYTE_LIMIT): string[] {
  if (Buffer.byteLength(text, "utf8") <= limit) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (Buffer.byteLength(remaining, "utf8") <= limit) {
      chunks.push(remaining);
      break;
    }

    let lo = 0;
    let hi = remaining.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (Buffer.byteLength(remaining.slice(0, mid), "utf8") <= limit) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }

    let splitAt = lo;

    const searchStart = Math.max(0, Math.floor(splitAt * 0.8));
    const lastNewline = remaining.lastIndexOf("\n", splitAt - 1);
    if (lastNewline >= searchStart) {
      splitAt = lastNewline + 1;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt);
  }

  return chunks;
}

export const CONSTANTS = {
  AES_BLOCK_SIZE: 32,
  AES_KEY_LENGTH: 43,
};
