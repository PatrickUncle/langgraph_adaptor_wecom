import {
  AIBotClient,
  createAIBotClient,
  generateReqId,
  getAccessToken as _getAccessToken,
  agentSendText as _agentSendText,
  agentSendMedia as _agentSendMedia,
  agentUploadMedia as _agentUploadMedia,
  agentDownloadMedia as _agentDownloadMedia,
  webhookSendText as _webhookSendText,
  webhookSendMarkdown as _webhookSendMarkdown,
  webhookSendImage as _webhookSendImage,
  webhookUploadFile as _webhookUploadFile,
  webhookSendFile as _webhookSendFile,
  setApiBaseUrl,
  setConfigProxyUrl,
} from "../wecom/index.ts";
import { splitTextByByteLimit } from "../utils/cache.ts";
import { logger } from "../utils/logger.ts";

interface WecomPluginConfig {
  botId: string;
  secret: string;
  debug?: boolean;
  autoReconnect?: boolean;
  maxReconnectAttempts?: number;
  wsUrl?: string;
  agent?: {
    corpId: string;
    corpSecret: string;
    agentId: string | number;
  };
  apiBaseUrl?: string;
  proxyUrl?: string;
}

interface WecomIncomingMessage {
  msgid: string;
  chatid?: string;
  fromUserid: string;
  chattype?: string;
  msgtype: string;
  text?: string;
  image?: any;
  file?: any;
  voice?: any;
  mixed?: any;
  event?: any;
  create_time?: number;
}

interface WecomReply {
  sendText: (userid: string, content: string) => Promise<string>;
  sendStream: (streamId: string, text: string, finish: boolean) => Promise<string>;
  sendReasoningStream: (
    streamId: string,
    options: { reasoningText?: string; visibleText?: string; finish?: boolean },
  ) => Promise<string>;
  sendMessage: (chatId: string, content: string) => Promise<string>;
}

type WecomMessageHandler = (message: WecomIncomingMessage, reply: WecomReply) => Promise<void> | void;

export class WecomPlugin {
  #client: AIBotClient;
  #messageHandler: WecomMessageHandler | undefined;
  #config: WecomPluginConfig;
  #agentApi: Record<string, any>;
  #webhook: Record<string, any>;

  constructor(config: WecomPluginConfig) {
    if (!config?.botId || !config?.secret) {
      throw new Error("[WecomPlugin] botId and secret are required");
    }
    this.#config = config;

    if (config.apiBaseUrl) setApiBaseUrl(config.apiBaseUrl);
    if (config.proxyUrl) setConfigProxyUrl(config.proxyUrl);

    this.#client = createAIBotClient({
      botId: config.botId,
      secret: config.secret,
      autoReconnect: config.autoReconnect ?? true,
      maxReconnectAttempts: config.maxReconnectAttempts,
      wsUrl: config.wsUrl,
    });

    this.#agentApi = {
      sendText: async (params: any) => {
        this.#assertAgent();
        return _agentSendText({ agent: config.agent!, ...params });
      },
      sendImage: async (params: any) => {
        this.#assertAgent();
        return _agentSendMedia({ ...params, agent: config.agent!, mediaType: "image" });
      },
      sendFile: async (params: any) => {
        this.#assertAgent();
        return _agentSendMedia({ ...params, agent: config.agent!, mediaType: "file" });
      },
      sendVoice: async (params: any) => {
        this.#assertAgent();
        return _agentSendMedia({ ...params, agent: config.agent!, mediaType: "voice" });
      },
      sendVideo: async (params: any) => {
        this.#assertAgent();
        return _agentSendMedia({ ...params, agent: config.agent!, mediaType: "video" });
      },
      uploadMedia: async (params: any) => {
        this.#assertAgent();
        return _agentUploadMedia({ agent: config.agent!, ...params });
      },
      downloadMedia: async (params: any) => {
        this.#assertAgent();
        return _agentDownloadMedia({ agent: config.agent!, ...params });
      },
      getAccessToken: () => {
        this.#assertAgent();
        return _getAccessToken(config.agent!);
      },
    };

    this.#webhook = {
      sendText: _webhookSendText,
      sendMarkdown: _webhookSendMarkdown,
      sendImage: _webhookSendImage,
      sendFile: _webhookSendFile,
      uploadFile: _webhookUploadFile,
    };
  }

  #assertAgent(): void {
    if (!this.#config.agent) {
      throw new Error(
        "[WecomPlugin.agentApi] 需在 WecomPlugin 构造时传入 config.agent = { corpId, corpSecret, agentId }",
      );
    }
  }

  async connect(): Promise<void> {
    if (this.#config.debug) {
      logger.info("[plugin] Connecting to WeCom AI Bot");
    }
    await this.#client.connect(async (rawMessage: any) => {
      if (!this.#messageHandler) {
        if (this.#config.debug) {
          logger.debug("[plugin] No message handler registered, skipping message", {
            msgid: rawMessage.msgid,
          });
        }
        return;
      }

      const parsed = this.#parseMessage(rawMessage);
      const reply = this.#createReply(rawMessage);

      try {
        await this.#messageHandler(parsed, reply);
      } catch (error: any) {
        logger.error("[plugin] Message handler error", {
          error: error?.message || String(error),
          msgid: rawMessage.msgid,
        });
      }
    });

    if (this.#config.debug) {
      logger.info("[plugin] Connected to WeCom AI Bot");
    }
  }

  async disconnect(): Promise<void> {
    await this.#client.disconnect();
    if (this.#config.debug) {
      logger.info("[plugin] Disconnected from WeCom AI Bot");
    }
  }

  onMessage(handler: WecomMessageHandler): void {
    this.#messageHandler = handler;
  }

  async sendText(useridOrChatId: string, content: string): Promise<string> {
    return this.#client.sendMessage(useridOrChatId, content);
  }

  async sendStream(frame: any, streamId: string, text: string, finish = false): Promise<string> {
    return this.#client.replyStream(frame, streamId, text, finish);
  }

  newStreamId(prefix = "stream"): string {
    return generateReqId(prefix);
  }

  get connected(): boolean {
    return this.#client.connected;
  }

  get rawClient(): AIBotClient {
    return this.#client;
  }

  get agentApi(): Record<string, any> {
    return this.#agentApi;
  }

  get webhook(): Record<string, any> {
    return this.#webhook;
  }

  #parseMessage(raw: any): WecomIncomingMessage {
    return {
      msgid: raw.msgid,
      chatid: raw.chatid,
      chattype: raw.chattype,
      fromUserid: raw.from?.userid ?? "",
      msgtype: raw.msgtype,
      text: raw.text?.content,
      image: raw.image,
      file: raw.file,
      voice: raw.voice,
      mixed: raw.mixed,
      event: raw.event,
      create_time: raw.create_time,
    };
  }

  #createReply(rawFrame: any): WecomReply {
    const self = this;
    const originalReqId = rawFrame?.req_id ?? "";
    const frame = { headers: { req_id: originalReqId } };
    return {
      sendText: async (userid: string, content: string) => self.#client.sendMessage(userid, content),
      sendStream: async (streamId: string, text: string, finish: boolean) =>
        self.#client.replyStream(frame, streamId, text, finish),
      sendReasoningStream: async (
        streamId: string,
        { reasoningText = "", visibleText = "", finish = false },
      ) => {
        const content = buildStreamContent({ reasoningText, visibleText, finish });
        return self.#client.replyStream(frame, streamId, content, finish);
      },
      sendMessage: async (chatId: string, content: string) => self.#client.sendMessage(chatId, content),
    };
  }
}

export function buildStreamContent({
  reasoningText = "",
  visibleText = "",
  finish = false,
}: {
  reasoningText?: string;
  visibleText?: string;
  finish?: boolean;
}): string {
  const reasoning = reasoningText.trim();
  const visible = visibleText.trim();

  if (!reasoning) {
    return visible;
  }

  const shouldCloseThink = finish || Boolean(visible);
  const thinkBlock = shouldCloseThink
    ? `<think>${reasoning}</think>`
    : `<think>${reasoning}`;

  return visible ? `${thinkBlock}\n${visible}` : thinkBlock;
}

export { splitTextByByteLimit, setApiBaseUrl, setConfigProxyUrl };
