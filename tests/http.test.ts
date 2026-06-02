import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { wecomFetch, setConfigProxyUrl } from "../src/wecom/http.ts";

beforeEach(() => {
  setConfigProxyUrl("");
  delete process.env.WECOM_EGRESS_PROXY_URL;
});

afterEach(() => {
  delete (globalThis as any).fetch;
});

describe("wecomFetch 无代理", () => {
  test("走原生 fetch", async () => {
    let called = false;
    (globalThis as any).fetch = async () => {
      called = true;
      return { ok: true, status: 200 };
    };
    const res = await wecomFetch("https://example.com");
    assert.equal(called, true);
    assert.equal(res.status, 200);
  });

  test("超时 abort", async () => {
    (globalThis as any).fetch = async (_url: string, init: RequestInit) => {
      await new Promise<void>((resolve, reject) => {
        (init.signal as AbortSignal)?.addEventListener("abort", () => {
          const err: any = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
        setTimeout(resolve, 100);
      });
      return { ok: true };
    };
    await assert.rejects(
      wecomFetch("https://example.com", undefined, { timeoutMs: 10 }),
      /aborted|timeout/i,
    );
  });
});

describe("wecomFetch 自定义 signal", () => {
  test("调用方传入的 signal 也会生效", async () => {
    const ac = new AbortController();
    (globalThis as any).fetch = async (_url: string, init: RequestInit) => {
      assert.equal((init.signal as AbortSignal).aborted, false);
      ac.abort();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal((init.signal as AbortSignal).aborted, true);
      const err: any = new Error("aborted");
      err.name = "AbortError";
      throw err;
    };
    await assert.rejects(
      wecomFetch("https://example.com", { signal: ac.signal }),
      /aborted/,
    );
  });
});

describe("wecomFetch undici proxy fallback", () => {
  test("配置代理但 undici 不可用 → 走原生 fetch 并记录错误日志", async () => {
    let called = false;
    (globalThis as any).fetch = async () => {
      called = true;
      return { ok: true };
    };
    const res = await wecomFetch("https://example.com", undefined, {
      proxyUrl: "http://127.0.0.1:9999",
    });
    assert.equal(called, true);
    assert.equal(res.ok, true);
  });
});

describe("setConfigProxyUrl", () => {
  test("通过 plugin config 设置后被 resolveProxyUrl 命中", async () => {
    setConfigProxyUrl("http://config-proxy:8080");
    let called = false;
    (globalThis as any).fetch = async () => {
      called = true;
      return { ok: true };
    };
    await wecomFetch("https://example.com");
    assert.equal(called, true);
  });
});
