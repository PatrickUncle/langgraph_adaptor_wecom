import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { AIBotClient, createAIBotClient } from "../src/wecom/ai-bot.ts";

class MockWSClient {
  isConnected = false;
  listeners: Map<string, Function[]> = new Map();

  on(event: string, fn: Function): this {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event)!.push(fn);
    return this;
  }
  once(event: string, fn: Function): this {
    return this.on(event, fn);
  }
  off(event: string, fn: Function): this {
    const list = this.listeners.get(event);
    if (!list) return this;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
    return this;
  }
  emit(event: string, ...args: any[]): void {
    const list = this.listeners.get(event) ?? [];
    for (const fn of list) {
      try {
        fn(...args);
      } catch {
        // ignore
      }
    }
  }
  connect(): this {
    this.isConnected = true;
    setImmediate(() => {
      this.emit("connected");
      this.emit("authenticated");
    });
    return this;
  }
  async disconnect(): Promise<void> {
    this.isConnected = false;
    this.emit("disconnected", "manual");
  }
  async replyStream(_frame: any, _streamId: string, _text: string, _finish: boolean): Promise<any> {
    return { headers: { req_id: "REQ_ID" } };
  }
  async sendMessage(chatid: string, body: any): Promise<any> {
    return { headers: { req_id: `MSG-${chatid}-${Date.now()}` }, body };
  }
  async downloadFile(): Promise<any> {
    return { buffer: Buffer.from("x"), filename: "x" };
  }
}

describe("AIBotClient", () => {
  let mock: MockWSClient;

  beforeEach(() => {
    mock = new MockWSClient();
  });

  test("构造时必填 botId + secret（实际由 WecomPlugin 层校验，此处只做基础构造）", () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    assert.equal(c.connected, false);
    assert.equal(c.reconnectCount, 0);
  });

  test("connect 后 connected=true", async () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await c.connect(() => {});
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(c.connected, true);
    await c.disconnect();
  });

  test("disconnect 后 connected=false", async () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await c.connect(() => {});
    await new Promise((r) => setTimeout(r, 30));
    await c.disconnect();
    assert.equal(c.connected, false);
  });

  test("入站消息回调 + 自动去重（同 msgid 只处理一次）", async () => {
    const received: string[] = [];
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await c.connect(async (msg) => {
      received.push(msg.msgid);
    });
    await new Promise((r) => setTimeout(r, 30));

    const frame = {
      body: {
        msgid: "M1",
        msgtype: "text",
        text: { content: "hi" },
        from: { userid: "u1" },
      },
    };
    mock.emit("message", frame);
    mock.emit("message", frame);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(received.length, 1, "去重失败");
    assert.equal(received[0], "M1");

    const frame2 = {
      body: {
        msgid: "M2",
        msgtype: "text",
        text: { content: "hi2" },
        from: { userid: "u1" },
      },
    };
    mock.emit("message", frame2);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(received.length, 2);
    await c.disconnect();
  });

  test("event 也会被分发给 handler", async () => {
    const received: any[] = [];
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await c.connect(async (msg) => {
      received.push({ id: msg.msgid, type: msg.msgtype });
    });
    await new Promise((r) => setTimeout(r, 30));

    const ev = { body: { msgid: "E1", msgtype: "event", event: { event_type: "enter_chat" } } };
    mock.emit("event", ev);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(received.length, 1);
    assert.equal(received[0].id, "E1");
    await c.disconnect();
  });

  test("sendMessage 调用底层 SDK", async () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await c.connect(() => {});
    await new Promise((r) => setTimeout(r, 30));

    const id = await c.sendMessage("u-1", "hi");
    assert.ok(id.length > 0);
    await c.disconnect();
  });

  test("sendMessage 在未连接时抛错", async () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    await assert.rejects(c.sendMessage("u", "x"), /not connected/);
  });

  test("handler 抛错被捕获，不影响下一次消息", async () => {
    const c = new AIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    let calls = 0;
    await c.connect(async (msg) => {
      calls += 1;
      if (msg.msgid === "ERR") throw new Error("handler boom");
    });
    await new Promise((r) => setTimeout(r, 30));

    mock.emit("message", { body: { msgid: "ERR", msgtype: "text", text: { content: "x" } } });
    await new Promise((r) => setTimeout(r, 10));
    mock.emit("message", { body: { msgid: "OK", msgtype: "text", text: { content: "y" } } });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls, 2);
    await c.disconnect();
  });

  test("createAIBotClient 工厂", () => {
    const c = createAIBotClient({ botId: "B", secret: "S", __wsClient: mock as any });
    assert.ok(c instanceof AIBotClient);
  });
});
