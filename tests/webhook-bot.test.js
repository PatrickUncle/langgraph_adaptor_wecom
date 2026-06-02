/**
 * webhook-bot 测试
 */

import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";

import {
  webhookSendText,
  webhookSendMarkdown,
  webhookSendImage,
  webhookSendFile,
  webhookUploadFile,
} from "../src/wecom/webhook-bot.js";

const URL = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123";

afterEach(() => {
  delete globalThis.fetch;
});

function stubFetch(handler) {
  globalThis.fetch = async (...args) => handler(...args);
}

describe("webhookSendText", () => {
  test("成功", async () => {
    let body;
    stubFetch(async (_url, init) => {
      body = JSON.parse(init.body);
      return { json: async () => ({ errcode: 0 }) };
    });
    await webhookSendText({ url: URL, content: "hi" });
    assert.equal(body.msgtype, "text");
    assert.equal(body.text.content, "hi");
  });

  test("提及列表", async () => {
    let body;
    stubFetch(async (_url, init) => {
      body = JSON.parse(init.body);
      return { json: async () => ({ errcode: 0 }) };
    });
    await webhookSendText({
      url: URL,
      content: "hi",
      mentionedList: ["@all"],
    });
    assert.deepEqual(body.text.mentioned_list, ["@all"]);
  });

  test("失败时抛错", async () => {
    stubFetch(async () => ({ json: async () => ({ errcode: 40001, errmsg: "bad" }) }));
    await assert.rejects(webhookSendText({ url: URL, content: "x" }), /40001/);
  });
});

describe("webhookSendMarkdown", () => {
  test("成功", async () => {
    let body;
    stubFetch(async (_url, init) => {
      body = JSON.parse(init.body);
      return { json: async () => ({ errcode: 0 }) };
    });
    await webhookSendMarkdown({ url: URL, content: "**md**" });
    assert.equal(body.msgtype, "markdown");
    assert.equal(body.markdown.content, "**md**");
  });
});

describe("webhookSendImage", () => {
  test("成功", async () => {
    let body;
    stubFetch(async (_url, init) => {
      body = JSON.parse(init.body);
      return { json: async () => ({ errcode: 0 }) };
    });
    await webhookSendImage({ url: URL, base64: "B64", md5: "MD5" });
    assert.equal(body.msgtype, "image");
    assert.equal(body.image.base64, "B64");
    assert.equal(body.image.md5, "MD5");
  });
});

describe("webhookUploadFile", () => {
  test("成功", async () => {
    stubFetch(async () => ({ json: async () => ({ media_id: "MEDIA_ID", errcode: 0 }) }));
    const mediaId = await webhookUploadFile({
      url: URL,
      buffer: Buffer.from("x"),
      filename: "a.txt",
    });
    assert.equal(mediaId, "MEDIA_ID");
  });

  test("缺少 key 抛错", async () => {
    await assert.rejects(
      webhookUploadFile({ url: "https://no-key.example/", buffer: Buffer.from("x"), filename: "a.txt" }),
      /key/,
    );
  });
});

describe("webhookSendFile", () => {
  test("成功", async () => {
    let body;
    stubFetch(async (_url, init) => {
      body = JSON.parse(init.body);
      return { json: async () => ({ errcode: 0 }) };
    });
    await webhookSendFile({ url: URL, mediaId: "M" });
    assert.equal(body.msgtype, "file");
    assert.equal(body.file.media_id, "M");
  });
});
