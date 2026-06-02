import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { TTLCache, MessageDeduplicator, splitTextByByteLimit } from "../src/utils/cache.ts";

describe("TTLCache", () => {
  test("set / get 正常读写", () => {
    const cache = new TTLCache<string>({ ttl: 1000 });
    cache.set("k1", "v1");
    assert.equal(cache.get("k1"), "v1");
    cache.destroy();
  });

  test("过期后返回 undefined", async () => {
    const cache = new TTLCache<string>({ ttl: 30, checkPeriod: 10 });
    cache.set("k", "v");
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(cache.get("k"), undefined);
    cache.destroy();
  });

  test("has 在过期时返回 false", async () => {
    const cache = new TTLCache<string>({ ttl: 30, checkPeriod: 10 });
    cache.set("k", "v");
    assert.equal(cache.has("k"), true);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(cache.has("k"), false);
    cache.destroy();
  });

  test("delete / clear", () => {
    const cache = new TTLCache<number>({ ttl: 1000 });
    cache.set("a", 1).set("b", 2);
    assert.equal(cache.delete("a"), true);
    assert.equal(cache.get("a"), undefined);
    cache.clear();
    assert.equal(cache.get("b"), undefined);
    cache.destroy();
  });

  test("set 返回 this（链式）", () => {
    const cache = new TTLCache<number>({ ttl: 1000 });
    const result = cache.set("a", 1);
    assert.equal(result, cache);
    cache.destroy();
  });
});

describe("MessageDeduplicator", () => {
  test("首次见到为 false，再次为 true", () => {
    const d = new MessageDeduplicator();
    assert.equal(d.isDuplicate("m1"), false);
    assert.equal(d.isDuplicate("m1"), true);
    assert.equal(d.isDuplicate("m2"), false);
  });

  test("markAsSeen 不做判断", () => {
    const d = new MessageDeduplicator();
    d.markAsSeen("m1");
    d.markAsSeen("m1");
    assert.equal(d.isDuplicate("m1"), true);
  });
});

describe("splitTextByByteLimit", () => {
  test("短文本单段", () => {
    const r = splitTextByByteLimit("hello", 100);
    assert.deepEqual(r, ["hello"]);
  });

  test("中英文混合按 UTF-8 字节切分", () => {
    const text = "中".repeat(100);
    const r = splitTextByByteLimit(text, 50);
    for (const chunk of r) {
      assert.ok(Buffer.byteLength(chunk, "utf8") <= 50, `chunk 超过字节限制: ${chunk}`);
    }
    assert.equal(r.join(""), text);
  });

  test("优先在换行处切分", () => {
    const text = "a".repeat(50) + "\n" + "b".repeat(50);
    const r = splitTextByByteLimit(text, 60);
    assert.equal(r[0].endsWith("\n"), true);
  });

  test("空字符串返回单段", () => {
    assert.deepEqual(splitTextByByteLimit(""), [""]);
  });
});
