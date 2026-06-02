import { WSClient, generateReqId } from "@wecom/aibot-node-sdk";
import { logger } from "../utils/logger.ts";
import {
  WS_HEARTBEAT_INTERVAL_MS,
  WS_MAX_RECONNECT_ATTEMPTS,
} from "./constants.ts";
import { MessageDeduplicator } from "../utils/cache.ts";

interface AIBotClientConfig {
  botId: string;
  secret: string;
  wsUrl?: string;
  autoReconnect?: boolean;
  maxReconnectAttempts?: number;
  heartbeatIntervalMs?: number;
  reconnectIntervalMs?: number;
  __wsClient?: any;
}

interface AIBotInboundMessage {
  msgid: string;
  chatid?: string;
  chattype?: string;
  from?: { userid: string };
  msgtype: string;
  text?: { content: string };
  create_time?: number;
  image?: any;
  file?: any;
  voice?: any;
  mixed?: any;
  quote?: any;
  event?: any;
  response_url?: string;
  req_id?: string;
}

type MessageHandler = (message: AIBotInboundMessage) => Promise<void> | void;

function parseMessageFrame(frame: any): AIBotInboundMessage | null {
  if (!frame) return null;
  const body = frame.body ?? {};
  if (!body) return null;
  return {
    msgid: String(body.msgid ?? ""),
    chatid: body.chatid ? String(body.chatid) : undefined,
    chattype: body.chattype,
    from: body.from ? { userid: String(body.from.userid ?? "") } : undefined,
    msgtype: String(body.msgtype ?? ""),
    text: body.text ? { content: String(body.text.content ?? "") } : undefined,
    create_time: body.create_time ? Number(body.create_time) : undefined,
    image: body.image,
    file: body.file,
    voice: body.voice,
    mixed: body.mixed,
    quote: body.quote,
    event: body.event,
    response_url: body.response_url,
    req_id: String(frame.headers?.req_id ?? ""),
  };
}

export class AIBotClient {
  config: AIBotClientConfig;
  wsClient: WSClient | undefined;
  messageHandler: MessageHandler | undefined;
  reconnectCount = 0;
  maxReconnectAttempts: number;
  isConnected = false;
  connectPromise: Promise<void> | undefined;
  deduplicator = new MessageDeduplicator();

  constructor(config: AIBotClientConfig) {
    this.config = config;
    this.maxReconnectAttempts = config.maxReconnectAttempts ?? WS_MAX_RECONNECT_ATTEMPTS;
  }

  get connected(): boolean {
    return this.isConnected && !!(this.wsClient?.isConnected);
  }

  get client(): WSClient | undefined {
    return this.wsClient;
  }

  async connect(handler?: MessageHandler): Promise<void> {
    if (this.connectPromise) {
      return this.connectPromise;
    }
    this.messageHandler = handler;
    this.connectPromise = this.doConnect();
    try {
      await this.connectPromise;
    } finally {
      this.connectPromise = undefined;
    }
  }

  private async doConnect(): Promise<void> {
    logger.info("[wecom/ai-bot] Connecting to WeCom AI Bot", { botId: this.config.botId });

    const client: WSClient = this.config.__wsClient
      ? this.config.__wsClient
      : (new WSClient({
        botId: this.config.botId,
        secret: this.config.secret,
        ...(this.config.wsUrl ? { wsUrl: this.config.wsUrl } : {}),
        ...(this.config.heartbeatIntervalMs ? { heartbeatInterval: this.config.heartbeatIntervalMs } : { heartbeatInterval: WS_HEARTBEAT_INTERVAL_MS }),
        ...(this.config.reconnectIntervalMs ? { reconnectInterval: this.config.reconnectIntervalMs } : {}),
        maxReconnectAttempts: this.config.maxReconnectAttempts ?? 10,
      } as any));
    this.wsClient = client;

    client.on("connected", () => {
      logger.info("[wecom/ai-bot] Connected", { botId: this.config.botId });
      this.isConnected = true;
      this.reconnectCount = 0;
    });

    client.on("authenticated", () => {
      logger.info("[wecom/ai-bot] Authenticated", { botId: this.config.botId });
    });

    client.on("disconnected", (reason?: string) => {
      logger.warn("[wecom/ai-bot] Disconnected", { botId: this.config.botId, reason });
      this.isConnected = false;
    });

    client.on("error", (error: Error) => {
      logger.error("[wecom/ai-bot] Connection error", {
        botId: this.config.botId,
        error: error?.message || String(error),
      });
    });

    client.on("message", async (frame: any) => {
      try {
        const msg = parseMessageFrame(frame);
        if (!msg) return;
        if (this.deduplicator.isDuplicate(msg.msgid)) {
          logger.debug("[wecom/ai-bot] Duplicate message skipped", { msgid: msg.msgid });
          return;
        }
        if (this.messageHandler) {
          await this.messageHandler(msg);
        }
      } catch (error: any) {
        logger.error("[wecom/ai-bot] Error handling message", {
          error: error?.message || String(error),
        });
      }
    });

    client.on("event", async (frame: any) => {
      try {
        const msg = parseMessageFrame(frame);
        if (!msg) return;
        if (this.messageHandler) {
          await this.messageHandler(msg);
        }
      } catch (error: any) {
        logger.error("[wecom/ai-bot] Error handling event", {
          error: error?.message || String(error),
        });
      }
    });

    client.connect();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  async sendMessage(chatId: string, content: string): Promise<string> {
    if (!this.wsClient?.isConnected) {
      throw new Error("AI Bot client is not connected");
    }
    logger.debug("[wecom/ai-bot] Sending message", { chatId, contentLength: content.length });
    const result = await this.wsClient.sendMessage(chatId, {
      msgtype: "markdown",
      markdown: { content },
    });
    return result?.headers?.req_id ?? `wecom-ws-${Date.now()}`;
  }

  async replyStream(frame: any, streamId: string, text: string, finish: boolean): Promise<string> {
    if (!this.wsClient?.isConnected) {
      throw new Error("AI Bot client is not connected");
    }
    await this.wsClient.replyStream(frame, streamId, text, finish);
    return streamId;
  }

  async sendActiveMessage(chatId: string, content: string): Promise<string> {
    return this.sendMessage(chatId, content);
  }

  async disconnect(): Promise<void> {
    if (this.wsClient) {
      try {
        await this.wsClient.disconnect();
      } catch (error: any) {
        logger.warn("[wecom/ai-bot] Error during disconnect", { error: error?.message });
      }
      this.isConnected = false;
      logger.info("[wecom/ai-bot] Disconnected", { botId: this.config.botId });
    }
  }

  static generateReqId(prefix?: string): string {
    return generateReqId(prefix || "");
  }
}

export function createAIBotClient(config: AIBotClientConfig): AIBotClient {
  return new AIBotClient(config);
}

interface AIBotCredentials {
  botId: string;
  secret: string;
}

interface ConnectionTestResult {
  success: boolean;
  message: string;
}

export async function testAIBotConnection(credentials: AIBotCredentials): Promise<ConnectionTestResult> {
  const client = new AIBotClient({
    botId: credentials.botId,
    secret: credentials.secret,
    autoReconnect: false,
    maxReconnectAttempts: 1,
  });

  try {
    await client.connect();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 3000);
      if (client.client?.once) {
        client.client.once("authenticated", () => {
          clearTimeout(timer);
          resolve();
        });
      }
    });
    await client.disconnect();
    return { success: true, message: "连接成功" };
  } catch (error: any) {
    return { success: false, message: error?.message || String(error) };
  }
}

export { generateReqId };
