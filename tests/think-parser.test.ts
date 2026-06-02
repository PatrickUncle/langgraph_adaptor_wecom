import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeThinkingTags,
  splitThinkingContent,
  hasThinkingTag,
} from "../src/wecom/think-parser.ts";

describe("normalizeThinkingTags", () => {
  test("think -> <think>", () => {
    assert.equal(normalizeThinkingTags("<think>hi</think>"), "<think>hi</think>");
  });

  test("thinking -> <think>", () => {
    assert.equal(normalizeThinkingTags("<thinking>hi</thinking>"), "<think>hi</think>");
  });

  test("thought -> <think>", () => {
    assert.equal(normalizeThinkingTags("<thought>hi</thought>"), "<think>hi</think>");
  });

  test("大小写 + 空格 不影响", () => {
    assert.equal(
      normalizeThinkingTags("<  THINK >hi</  THINK >"),
      "<think>hi</think>",
    );
  });

  test("代码块内的标签不归一化", () => {
    const text = "```\n<think>code</think>\n```";
    assert.equal(normalizeThinkingTags(text), text);
  });

  test("inline code 内的标签不归一化", () => {
    const text = "Use `<think>` tag";
    assert.equal(normalizeThinkingTags(text), text);
  });
});

describe("splitThinkingContent", () => {
  test("无 think 标签", () => {
    const r = splitThinkingContent("hello world");
    assert.deepEqual(r, { reasoning: "", visible: "hello world" });
  });

  test("正常 think 标签", () => {
    const r = splitThinkingContent("<think>\nthinking\n</think>\nanswer");
    assert.equal(r.reasoning, "thinking");
    assert.equal(r.visible, "answer");
  });
});

describe("hasThinkingTag", () => {
  test("有 think 标签", () => {
    assert.equal(hasThinkingTag("<think>x"), true);
    assert.equal(hasThinkingTag("<thinking>x"), true);
    assert.equal(hasThinkingTag("<thought>x"), true);
  });
  test("无 think 标签", () => {
    assert.equal(hasThinkingTag("hello"), false);
  });
});
