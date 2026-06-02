import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  generateAgentId,
  getDynamicAgentConfig,
  shouldTriggerGroupResponse,
  shouldUseDynamicAgent,
  extractGroupMessageContent,
} from "../src/wecom/dynamic-agent.ts";

describe("generateAgentId", () => {
  test("DM 模式", () => {
    assert.equal(generateAgentId("dm", "user-001"), "wecom-dm-user-001");
  });

  test("群模式", () => {
    assert.equal(generateAgentId("group", "chat-abc"), "wecom-group-chat-abc");
  });

  test("非 default 账号会嵌入命名空间", () => {
    assert.equal(
      generateAgentId("dm", "user-001", "acc2"),
      "wecom-acc2-dm-user-001",
    );
  });

  test("default 账号不嵌入命名空间", () => {
    assert.equal(
      generateAgentId("group", "x", "default"),
      "wecom-group-x",
    );
  });

  test("特殊字符会做 sanitize", () => {
    assert.equal(generateAgentId("dm", "User@001!"), "wecom-dm-user_001_");
  });
});

describe("getDynamicAgentConfig", () => {
  test("默认全部启用", () => {
    const cfg = getDynamicAgentConfig({});
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.dmCreateAgent, true);
    assert.equal(cfg.groupEnabled, true);
    assert.equal(cfg.groupRequireMention, true);
  });

  test("显式禁用", () => {
    const cfg = getDynamicAgentConfig({
      dynamicAgents: { enabled: false },
      groupChat: { enabled: false, requireMention: false },
    });
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.groupEnabled, false);
    assert.equal(cfg.groupRequireMention, false);
  });
});

describe("shouldTriggerGroupResponse", () => {
  test("groupEnabled=false 时永不触发", () => {
    const r = shouldTriggerGroupResponse({
      message: { text: "@bot hi" },
      config: { groupChat: { enabled: false } },
    });
    assert.equal(r, false);
  });

  test("不要求 @ 时直接触发", () => {
    const r = shouldTriggerGroupResponse({
      message: { text: "hello" },
      config: { groupChat: { enabled: true, requireMention: false } },
    });
    assert.equal(r, true);
  });

  test("要求 @ 但 mentionedList 命中 bot 自身时触发", () => {
    const r = shouldTriggerGroupResponse({
      message: { text: "hi", mentionedList: ["bot-001", "user-002"] },
      botMention: "bot-001",
      config: { groupChat: { enabled: true, requireMention: true } },
    });
    assert.equal(r, true);
  });

  test("要求 @ 且 mentionPatterns 命中时触发", () => {
    const r = shouldTriggerGroupResponse({
      message: { text: "@bot hi" },
      config: {
        groupChat: {
          enabled: true,
          requireMention: true,
          mentionPatterns: ["@"],
        },
      },
    });
    assert.equal(r, true);
  });

  test("未命中时不触发", () => {
    const r = shouldTriggerGroupResponse({
      message: { text: "hello" },
      config: { groupChat: { enabled: true, requireMention: true, mentionPatterns: ["@bot"] } },
    });
    assert.equal(r, false);
  });
});

describe("shouldUseDynamicAgent", () => {
  test("默认 true", () => {
    assert.equal(shouldUseDynamicAgent({}), true);
  });
  test("显式禁用", () => {
    assert.equal(
      shouldUseDynamicAgent({ dynamicAgents: { enabled: false } }),
      false,
    );
  });
});

describe("extractGroupMessageContent", () => {
  test("去掉开头的 @xxx", () => {
    assert.equal(extractGroupMessageContent("@user1 @user2 hello"), "hello");
  });
  test("无 @ 时原样返回", () => {
    assert.equal(extractGroupMessageContent("hello world"), "hello world");
  });
  test("非字符串返回空", () => {
    assert.equal(extractGroupMessageContent(null as unknown as string), "");
  });
});
