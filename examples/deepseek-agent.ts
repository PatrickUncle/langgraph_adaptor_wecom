/**
 * DeepSeek 智能体接入示例
 *
 * 使用 LangGraph StateGraph + ChatOpenAI(DeepSeek) 构建智能体，
 * 通过 WecomPlugin 接入企业微信，实现消息的流式推理和回复。
 *
 * 核心流程:
 *   user message → WecomPlugin → LangGraph StateGraph
 *                                   ↓
 *                              model.invoke()
 *                                   ↓
 *                          streamEvents("on_chat_model_stream")
 *                                   ↓
 *                    ┌── reasoning_content → 控制台 + sendReasoningStream
 *                    └── content            → 控制台 + sendReasoningStream
 *                                   ↓
 *                     sendReasoningStream(finish=true) 结束流
 *
 * 环境变量:
 *   DEEPSEEK_API_KEY    - DeepSeek API 密钥（必填）
 *   DEEPSEEK_MODEL      - 模型名，默认 deepseek-v4-flash（可选）
 *   WECOM_BOT_ID        - 企业微信智能机器人 ID（必填）
 *   WECOM_SECRET        - 企业微信智能机器人 Secret（必填）
 *
 * 运行:
 *   DEEPSEEK_API_KEY=sk-xxx \
 *   WECOM_BOT_ID=xxx \
 *   WECOM_SECRET=xxx \
 *   npx tsx examples/deepseek-agent.ts
 *
 * 指定模型:
 *   DEEPSEEK_MODEL=deepseek-v4-flash \
 *   DEEPSEEK_API_KEY=sk-xxx \
 *   WECOM_BOT_ID=xxx \
 *   WECOM_SECRET=xxx \
 *   npx tsx examples/deepseek-agent.ts
 */
import { WecomPlugin } from "../src/index.ts";
import { ChatOpenAI } from "@langchain/openai";
import { StateGraph, MessagesAnnotation, START } from "@langchain/langgraph";
import { HumanMessage, SystemMessage, AIMessageChunk } from "@langchain/core/messages";

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

if (!DEEPSEEK_API_KEY) {
  console.error("请设置环境变量 DEEPSEEK_API_KEY");
  process.exit(1);
}

if (!process.env.WECOM_BOT_ID || !process.env.WECOM_SECRET) {
  console.error("请设置环境变量 WECOM_BOT_ID 和 WECOM_SECRET");
  process.exit(1);
}

/**
 * 创建 DeepSeek LLM 实例
 * 通过 OpenAI 兼容接口（baseURL 指向 DeepSeek API）调用 deepseek 模型
 */
const model = new ChatOpenAI({
  model: DEEPSEEK_MODEL,
  apiKey: DEEPSEEK_API_KEY,
  configuration: {
    baseURL: DEEPSEEK_BASE_URL,
  },
  temperature: 0.7,
});

const systemPrompt = new SystemMessage("你是一个智能助手，请用中文友好地回答问题。");

/**
 * LangGraph 的 model 节点
 * 将系统提示词 + 对话历史传给 LLM，返回 LLM 回复
 */
async function callModel(state: typeof MessagesAnnotation.State) {
  const response = await model.invoke([systemPrompt, ...state.messages]);
  return { messages: [response] };
}

/**
 * 构建 LangGraph 计算图
 * 单节点图：接收用户消息 → 调用 LLM → 返回回复
 */
const agentGraph = new StateGraph(MessagesAnnotation)
  .addNode("call_model", callModel)
  .addEdge(START, "call_model")
  .compile();

const plugin = new WecomPlugin({
  botId: process.env.WECOM_BOT_ID!,
  secret: process.env.WECOM_SECRET!,
});

plugin.onMessage(async (message, reply) => {
  if (!message.text || !message.fromUserid) return;

  const streamId = plugin.newStreamId();

  try {
    // 使用 streamEvents 逐 token 获取 LLM 输出
    // 通过 on_chat_model_stream 事件拿到每个 token chunk
    const stream = await agentGraph.streamEvents(
      { messages: [new HumanMessage(message.text)] },
      { version: "v2" },
    );

    let fullContent = "";
    let fullReasoning = "";
    let hasReasoning = false;
    let lastPushTime = 0;
    const PUSH_INTERVAL_MS = 1500;

    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`📩 收到: ${message.text}`);
    console.log("──────────────────────────────");

    for await (const event of stream) {
      if (event.event === "on_chat_model_stream") {
        const chunk = event.data?.chunk as AIMessageChunk | undefined;
        if (!chunk) continue;

        // reasoning_content 是 DeepSeek API 返回的独立思考字段，每个 chunk 是增量（delta）
        const content = chunk.content;
        const reasoningContent = chunk.additional_kwargs?.reasoning_content as string | undefined;

        if (typeof content === "string" && content) {
          fullContent += content;
          process.stdout.write(content);
        }

        if (typeof reasoningContent === "string" && reasoningContent) {
          if (!hasReasoning) {
            console.log("\n🤔 思考中...\n");
            hasReasoning = true;
          }
          process.stdout.write(reasoningContent);
          fullReasoning += reasoningContent;
        }

        // 按时间节流推送，最多每 1.5 秒推一次，避免 SDK 队列堆积
        const now = Date.now();
        if (now - lastPushTime >= PUSH_INTERVAL_MS && (fullContent || fullReasoning)) {
          lastPushTime = now;
          reply.sendReasoningStream(streamId, {
            reasoningText: fullReasoning,
            visibleText: fullContent,
            finish: false,
          }).catch(() => {});
        }
      }
    }

    if (hasReasoning) {
      console.log("\n\n──────────────────────────────");
      console.log("💭 完整思考过程:");
      console.log(fullReasoning);
    }
    if (fullContent) {
      console.log("\n──────────────────────────────");
      console.log("✅ 最终回复:", fullContent);
    }
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

    // 推送最终结果并标记流结束
    if (fullContent) {
      await reply.sendReasoningStream(streamId, {
        reasoningText: fullReasoning,
        visibleText: fullContent,
        finish: true,
      });
    } else {
      await reply.sendText(message.fromUserid, "抱歉，我没有生成有效的回复内容。");
    }
  } catch (error: any) {
    console.error("\n❌ Agent error:", error);
    await reply.sendText(message.fromUserid, `处理消息时出错：${error?.message || error}`);
  }
});

await plugin.connect();
