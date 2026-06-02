import type { WecomPlugin } from "./wecom-plugin.ts";

interface WecomTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  invoke: (args: any) => Promise<string>;
}

interface CreateWecomToolsOptions {
  plugin?: WecomPlugin;
  enable?: {
    agentApi?: boolean;
    webhook?: boolean;
    activeSend?: boolean;
    uploadMedia?: boolean;
  };
}

export function createWecomTools({ plugin, enable }: CreateWecomToolsOptions = {}): WecomTool[] {
  if (!plugin) throw new Error("[createWecomTools] plugin is required");

  const flags = {
    agentApi: true,
    webhook: true,
    activeSend: true,
    uploadMedia: true,
    ...(enable ?? {}),
  };

  const tools: WecomTool[] = [];

  if (flags.activeSend) {
    tools.push({
      name: "wecom_active_send_text",
      description:
        "通过企业微信智能机器人（WebSocket 长连接）主动发送一条 markdown 消息。" +
        "适用于无需指定 user/chatId 的场景（如主动通知）。",
      parameters: {
        type: "object",
        properties: {
          userid: {
            type: "string",
            description: "目标用户 userid（单聊）或 chatid（群聊）",
          },
          content: {
            type: "string",
            description: "markdown 消息内容",
          },
        },
        required: ["userid", "content"],
      },
      invoke: async ({ userid, content }: { userid: string; content: string }) => {
        const messageId = await plugin.sendText(userid, content);
        return `ok: ${messageId}`;
      },
    });
  }

  if (flags.agentApi) {
    tools.push({
      name: "wecom_send_text",
      description:
        "通过企业微信自建应用 Agent API 主动发送文本或 markdown 消息给指定 user / party / tag / appchat。",
      parameters: {
        type: "object",
        properties: {
          toUser: { type: "string", description: "目标用户 userid（多个用 | 分隔）" },
          toParty: { type: "string", description: "目标部门 id" },
          toTag: { type: "string", description: "目标标签 id" },
          chatId: { type: "string", description: "群聊 chatid（与上面三个互斥）" },
          text: { type: "string", description: "消息内容" },
          format: {
            type: "string",
            enum: ["text", "markdown"],
            description: "消息格式，默认 text",
          },
        },
        required: ["text"],
      },
      invoke: async (args: any) => {
        await plugin.agentApi.sendText(args);
        return "ok";
      },
    });

    if (flags.uploadMedia) {
      tools.push({
        name: "wecom_send_media_file",
        description:
          "上传本地文件到企业微信并通过 Agent API 发送给指定 user / chat。" +
          "type=image 时发送图片消息，type=file 时发送文件消息。",
        parameters: {
          type: "object",
          properties: {
            localPath: { type: "string", description: "本地文件绝对路径" },
            bufferBase64: {
              type: "string",
              description: "文件内容的 base64 编码（与 localPath 互斥）",
            },
            filename: { type: "string", description: "文件名" },
            mediaType: {
              type: "string",
              enum: ["image", "file", "voice", "video"],
              description: "媒体类型",
            },
            toUser: { type: "string" },
            toParty: { type: "string" },
            toTag: { type: "string" },
            chatId: { type: "string" },
          },
          required: ["filename", "mediaType"],
        },
        invoke: async (args: any) => {
          let buffer: Buffer;
          if (args.bufferBase64) {
            buffer = Buffer.from(args.bufferBase64, "base64");
          } else if (args.localPath) {
            const fs = await import("node:fs/promises");
            buffer = await fs.readFile(args.localPath);
          } else {
            throw new Error("必须提供 localPath 或 bufferBase64");
          }
          const mediaId = await plugin.agentApi.uploadMedia({
            type: args.mediaType,
            buffer,
            filename: args.filename,
          });
          const sender = ["image", "voice", "video", "file"].includes(args.mediaType)
            ? args.mediaType
            : "file";
          await plugin.agentApi[sender === "image" ? "sendImage" : sender === "voice" ? "sendVoice" : sender === "video" ? "sendVideo" : "sendFile"]({
            toUser: args.toUser,
            toParty: args.toParty,
            toTag: args.toTag,
            chatId: args.chatId,
            mediaId,
          });
          return `ok: media_id=${mediaId}`;
        },
      });
    }
  }

  if (flags.webhook) {
    tools.push({
      name: "wecom_webhook_send_text",
      description: "通过群机器人 Webhook 发送文本消息（可附 @ 提及）",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "完整 webhook URL（含 key）" },
          content: { type: "string", description: "消息内容" },
          mentionedList: {
            type: "array",
            items: { type: "string" },
            description: "@ 的 userid 列表；['@all'] 表示 @所有人",
          },
        },
        required: ["url", "content"],
      },
      invoke: async ({ url, content, mentionedList }: { url: string; content: string; mentionedList?: string[] }) => {
        await plugin.webhook.sendText({ url, content, mentionedList });
        return "ok";
      },
    });

    tools.push({
      name: "wecom_webhook_send_markdown",
      description: "通过群机器人 Webhook 发送 markdown 消息",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          content: { type: "string" },
        },
        required: ["url", "content"],
      },
      invoke: async ({ url, content }: { url: string; content: string }) => {
        await plugin.webhook.sendMarkdown({ url, content });
        return "ok";
      },
    });

    tools.push({
      name: "wecom_webhook_send_image",
      description: "通过群机器人 Webhook 发送图片（需传入 base64 编码 + md5）",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string" },
          base64: { type: "string" },
          md5: { type: "string" },
        },
        required: ["url", "base64", "md5"],
      },
      invoke: async ({ url, base64, md5 }: { url: string; base64: string; md5: string }) => {
        await plugin.webhook.sendImage({ url, base64, md5 });
        return "ok";
      },
    });
  }

  return tools;
}
