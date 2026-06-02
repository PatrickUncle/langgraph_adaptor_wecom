/**
 * 思考过程流式推送测试示例
 *
 * 模拟模型的逐步推理过程，依次推送思考步骤到企业微信。
 * 不依赖任何 LLM，纯测试 sendReasoningStream 的状态转换效果。
 *
 * 状态转换:
 *   finish=false  → 持续推送思考内容（<think> 标签不闭合）
 *   finish=true   → 结束思考 + 展示最终回复（<think> 标签闭合 + 可见内容）
 *
 * 环境变量:
 *   WECOM_BOT_ID      - 企业微信智能机器人 ID（必填）
 *   WECOM_SECRET      - 企业微信智能机器人 Secret（必填）
 *
 * 运行:
 *   WECOM_BOT_ID=xxx WECOM_SECRET=xxx npx tsx examples/thinking-test.ts
 */
import { WecomPlugin } from "../src/index.ts";

const plugin = new WecomPlugin({
  botId: process.env.WECOM_BOT_ID!,
  secret: process.env.WECOM_SECRET!,
});

plugin.onMessage(async (message, reply) => {
  if (!message.text || !message.fromUserid) return;

  const streamId = plugin.newStreamId();

  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`📩 收到: ${message.text}`);
  console.log("──────────────────────────────");

  try {
    // 模拟模型的推理步骤：先逐步思考，再给出最终回复
    const steps = [
      { reasoning: "用户的问题需要先分析意图，拆解关键信息。" },
      { reasoning: "分析发现用户可能需要详细的步骤说明，需要结合知识库中的相关资料。" },
      { reasoning: "资料检索完成，开始组织语言结构，确保回答清晰易懂。" },
      { reasoning: "回答已整理完毕，即将呈现给用户。" },
      { visible: "这是模拟的最终回复内容。通过逐步推送，企业微信端可以看到思考过程到最终回复的完整呈现。" },
    ];

    let accumulatedReasoning = "";

    for (const step of steps) {
      if (step.reasoning) {
        accumulatedReasoning += (accumulatedReasoning ? "\n" : "") + step.reasoning;
        await sleep(1500);
        console.log(`🧠 推理: ${step.reasoning}`);
        // finish=false：持续推送思考内容，<think> 标签不闭合
        await reply.sendReasoningStream(streamId, {
          reasoningText: accumulatedReasoning,
          finish: false,
        });
      }

      if (step.visible) {
        await sleep(1000);
        console.log(`💬 回复: ${step.visible}`);
        // finish=true：闭合 <think> 标签，展示最终回复
        await reply.sendReasoningStream(streamId, {
          reasoningText: accumulatedReasoning,
          visibleText: step.visible,
          finish: true,
        });
      }
    }

    console.log("──────────────────────────────");
    console.log("✅ 推理过程:", accumulatedReasoning);
    console.log("✅ 最终回复:", steps[steps.length - 1].visible);
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
  } catch (error: any) {
    console.error("\n❌ 错误:", error);
  }
});

await plugin.connect();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
