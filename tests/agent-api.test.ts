import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  getAccessToken,
  agentSendText,
  agentUploadMedia,
  agentDownloadMedia,
  _resetTokenCacheForTest,
} from "../src/wecom/agent-api.ts";

function makeFetch(impl: (...args: any[]) => any): any {
  const calls: any[][] = [];
  const fn = async (...args: any[]) => {
    calls.push(args);
    return impl(...args);
  };
  fn.calls = calls;
  return fn;
}

interface Agent {
  corpId: string;
  corpSecret: string;
  agentId: string | number;
}

const AGENT: Agent = { corpId: "wxcorp-test", corpSecret: "secret-test", agentId: 1000002 };

beforeEach(() => {
  _resetTokenCacheForTest();
});

afterEach(() => {
  delete (globalThis as any).fetch;
});

describe("getAccessToken", () => {
  test("正常获取 token 并缓存", async () => {
    const tokenStub = makeFetch(async () => ({
      ok: true,
      json: async () => ({ errcode: 0, access_token: "ACCESS_TOKEN", expires_in: 7200 }),
    }));
    (globalThis as any).fetch = tokenStub;

    const t1 = await getAccessToken(AGENT);
    assert.equal(t1, "ACCESS_TOKEN");
    const t2 = await getAccessToken(AGENT);
    assert.equal(t2, "ACCESS_TOKEN");
    assert.equal(tokenStub.calls.length, 1);
  });

  test("并发去重：两个并发调用只请求 1 次", async () => {
    let callCount = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      callCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return {
        ok: true,
        json: async () => ({ errcode: 0, access_token: "TOK", expires_in: 7200 }),
      };
    });

    const [a, b] = await Promise.all([getAccessToken(AGENT), getAccessToken(AGENT)]);
    assert.equal(a, "TOK");
    assert.equal(b, "TOK");
    assert.equal(callCount, 1);
  });

  test("errcode !== 0 时抛错", async () => {
    (globalThis as any).fetch = makeFetch(async () => ({
      ok: true,
      json: async () => ({ errcode: 40001, errmsg: "invalid credential" }),
    }));
    await assert.rejects(getAccessToken(AGENT), /40001/);
  });
});

describe("agentSendText", () => {
  test("成功发送文本", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        json: async () => ({ errcode: 0 }),
      };
    });

    await agentSendText({
      agent: AGENT,
      toUser: "user1",
      text: "hello",
    });
  });

  test("errcode 失败时抛错", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        json: async () => ({ errcode: 40031, errmsg: "invalid userid" }),
      };
    });
    await assert.rejects(
      agentSendText({ agent: AGENT, toUser: "x", text: "hi" }),
      /40031/,
    );
  });

  test("部分用户失败时抛错（invaliduser）", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        json: async () => ({ errcode: 0, invaliduser: "ghost1|ghost2" }),
      };
    });
    await assert.rejects(
      agentSendText({ agent: AGENT, toUser: "x", text: "hi" }),
      /invaliduser/,
    );
  });
});

describe("agentUploadMedia", () => {
  test("成功上传", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        json: async () => ({ media_id: "MEDIA_ID", errcode: 0 }),
      };
    });
    const mediaId = await agentUploadMedia({
      agent: AGENT,
      type: "image",
      buffer: Buffer.from("hello"),
      filename: "test.png",
    });
    assert.equal(mediaId, "MEDIA_ID");
  });

  test("失败时抛错", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        json: async () => ({ errcode: 40004, errmsg: "invalid media type" }),
      };
    });
    await assert.rejects(
      agentUploadMedia({ agent: AGENT, type: "image", buffer: Buffer.from("x"), filename: "x.png" }),
      /40004/,
    );
  });
});

describe("agentDownloadMedia", () => {
  test("成功下载二进制", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        headers: { get: (k: string) => (k === "content-type" ? "image/png" : null) },
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      };
    });
    const r = await agentDownloadMedia({ agent: AGENT, mediaId: "MID" });
    assert.equal(r.contentType, "image/png");
    assert.equal(r.buffer.length, 4);
  });

  test("下载失败时返回 JSON 错误", async () => {
    let index = 0;
    (globalThis as any).fetch = makeFetch(async () => {
      index += 1;
      if (index === 1) {
        return {
          ok: true,
          json: async () => ({ errcode: 0, access_token: "T", expires_in: 7200 }),
        };
      }
      return {
        ok: true,
        headers: { get: (k: string) => (k === "content-type" ? "application/json" : null) },
        json: async () => ({ errcode: 40007, errmsg: "invalid media_id" }),
      };
    });
    await assert.rejects(
      agentDownloadMedia({ agent: AGENT, mediaId: "BAD" }),
      /40007/,
    );
  });
});
