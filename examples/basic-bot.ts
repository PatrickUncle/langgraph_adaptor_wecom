/**
 * 企业微信 WecomPlugin 完整功能示例
 *
 * 展示 WecomPlugin 的核心功能：
 *   1. 连接测试 —— testAIBotConnection
 *   2. 智能机器人接入 —— onMessage / sendText
 *   3. Agent API 主动发送 —— plugin.agentApi.sendText
 *   4. Webhook 群通知 —— plugin.webhook.sendMarkdown
 *   5. LangGraph Tool 生成 —— createWecomTools
 *
 * 环境变量:
 *   BOT_ID               - 企业微信智能机器人 ID（必填）
 *   SECRET               - 企业微信智能机器人 Secret（必填）
 *   AGENT_CORP_ID        - 自建应用 CorpId（可选，用于演示 Agent API）
 *   AGENT_CORP_SECRET    - 自建应用 CorpSecret（可选）
 *   AGENT_ID             - 自建应用 AgentId（可选）
 *   WECOM_WEBHOOK_URL    - 群机器人 Webhook URL（可选，用于演示 Webhook）
 *
 * 运行:
 *   BOT_ID=xxx SECRET=yyy npx tsx examples/basic-bot.ts
 *
 * 运行（完整功能）:
 *   BOT_ID=xxx SECRET=yyy \
 *   AGENT_CORP_ID=wx... AGENT_CORP_SECRET=... AGENT_ID=1000001 \
 *   WECOM_WEBHOOK_URL=https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=... \
 *   npx tsx examples/basic-bot.ts
 */
import {
  WecomPlugin,
  testAIBotConnection,
  logger,
  createWecomTools,
} from "../index.ts";

const BOT_ID = process.env.BOT_ID || "";
const SECRET = process.env.SECRET || "";
const AGENT = process.env.AGENT_CORP_ID && process.env.AGENT_CORP_SECRET && process.env.AGENT_ID
  ? {
      corpId: process.env.AGENT_CORP_ID,
      corpSecret: process.env.AGENT_CORP_SECRET,
      agentId: process.env.AGENT_ID,
    }
  : undefined;
const WEBHOOK_URL = process.env.WECOM_WEBHOOK_URL || "";

/**
 * 模拟 LangGraph Agent 的回复（无实际 LLM 调用）
 * @param input - 用户消息
 * @returns 模拟的回复内容
 */
async function runMyLangGraphAgent(input: string): Promise<string> {
  return `已收到您的消息："${input}"\n\n这是通过 WecomPlugin 桥接的 LangGraph Agent 回复。`;
}

async function main(): Promise<void> {
  console.log("==========================================");
  console.log("  langgraph-plugin-wecom 示例");
  console.log("==========================================\n");

  if (!BOT_ID || !SECRET) {
    console.error("❌ 请先在环境变量中提供 BOT_ID 与 SECRET");
    console.error("   BOT_ID=xxx SECRET=yyy npx tsx examples/basic-bot.ts");
    process.exit(1);
  }

  console.log("🔍 测试与智能机器人的连接...");
  const t0 = await testAIBotConnection({ botId: BOT_ID, secret: SECRET });
  if (t0.success) {
    console.log("✅ 连接成功：", t0.message);
  } else {
    console.warn("⚠️ 连接测试失败（仍会尝试正式连接）：", t0.message);
  }

  const plugin = new WecomPlugin({
    botId: BOT_ID,
    secret: SECRET,
    debug: true,
    autoReconnect: true,
    ...(AGENT ? { agent: AGENT } : {}),
  });

  plugin.onMessage(async (message: any, reply: any) => {
    console.log("\n📩 收到消息:");
    console.log("  from   :", message.fromUserid);
    console.log("  type   :", message.msgtype);
    console.log("  text   :", message.text);
    console.log("  chattype:", message.chattype);

    if (!message.text || !message.fromUserid) return;

    const result = await runMyLangGraphAgent(message.text);
    await reply.sendText(message.fromUserid, result);
  });

  try {
    await plugin.connect();
    console.log("\n✅ 已连接到企业微信智能机器人");
    console.log("   现在向机器人发送消息即可看到回复");
  } catch (error: any) {
    console.error("❌ 连接失败:", error?.message || error);
    process.exit(1);
  }

  // 连接后延迟 1 秒，演示 Agent API 和 Webhook 功能
  setTimeout(async () => {
    if (AGENT) {
      try {
        console.log("\n📤 演示 Agent API 主动发送...");
        await plugin.agentApi.sendText({
          toUser: "demo-userid",
          text: "**Hello** from `WecomPlugin.agentApi`",
          format: "markdown",
        });
        console.log("✅ Agent API 发送成功");
      } catch (error: any) {
        console.warn("⚠️ Agent API 演示失败：", error?.message);
      }
    }
    if (WEBHOOK_URL) {
      try {
        console.log("\n📣 演示 Webhook 群通知...");
        await plugin.webhook.sendMarkdown({
          url: WEBHOOK_URL,
          content: "**告警**：这是一条来自 langgraph-plugin-wecom 的测试通知",
        });
        console.log("✅ Webhook 发送成功");
      } catch (error: any) {
        console.warn("⚠️ Webhook 演示失败：", error?.message);
      }
    }

    const tools = createWecomTools({ plugin });
    console.log(`\n🛠️  createWecomTools 生成了 ${tools.length} 个 LangGraph Tool：`);
    for (const t of tools) console.log("   -", t.name, "::", t.description.slice(0, 40) + "...");
  }, 1000);

  process.stdin.resume();
  process.on("SIGINT", async () => {
    console.log("\n🛑 正在断开连接...");
    try {
      await plugin.disconnect();
    } catch {}
    console.log("✅ 已断开");
    process.exit(0);
  });
}

main().catch((error: any) => {
  logger.error("Fatal error", { error: error?.message || String(error) });
  process.exit(1);
});
