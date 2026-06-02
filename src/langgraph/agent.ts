import { AIBotClient, createAIBotClient } from "../wecom/index.ts";
import { logger } from "../utils/logger.ts";

interface AIBotChatHistory {
  role: "user" | "assistant" | "system";
  content: string;
}

interface WecomAgentConfig {
  aiBotCredentials: { botId: string; secret: string };
  debug?: boolean;
  autoReconnect?: boolean;
}

export class WecomAgent {
  #aiBotClient: AIBotClient;
  #aiBotCreds: { botId: string; secret: string };
  #debug: boolean;
  #chatHistory: AIBotChatHistory[] = [];
  #messageHandler: ((message: any) => Promise<void> | void) | undefined;

  constructor(config: WecomAgentConfig) {
    this.#debug = config.debug ?? false;
    this.#aiBotCreds = config.aiBotCredentials;

    this.#aiBotClient = createAIBotClient({
      botId: this.#aiBotCreds.botId,
      secret: this.#aiBotCreds.secret,
      autoReconnect: config.autoReconnect ?? true,
    });

    if (this.#debug) {
      logger.info("[wecom/agent] WecomAgent initialized", {
        hasAIBotCredentials: true,
        hasAIBotClient: true,
      });
    }
  }

  async connect(handler?: (message: any) => Promise<void> | void): Promise<void> {
    this.#messageHandler = handler;
    await this.#aiBotClient.connect(async (message) => {
      if (this.#debug) {
        logger.debug("[wecom/agent] Received message", {
          msgid: message.msgid,
          msgtype: message.msgtype,
        });
      }

      if (message.text?.content) {
        this.#chatHistory.push({ role: "user", content: message.text.content });
      }

      if (handler) {
        await handler(message);
      }
    });
  }

  async disconnect(): Promise<void> {
    await this.#aiBotClient.disconnect();
    if (this.#debug) {
      logger.info("[wecom/agent] Disconnected from AI Bot");
    }
  }

  get connected(): boolean {
    return this.#aiBotClient.connected;
  }

  async sendMessage(chatId: string, content: string): Promise<string> {
    if (!this.#aiBotClient.connected) {
      throw new Error("AI Bot客户端未连接，请先调用connect()");
    }
    if (this.#debug) {
      logger.debug("[wecom/agent] Sending message", { chatId, contentLength: content.length });
    }
    const messageId = await this.#aiBotClient.sendMessage(chatId, content);
    this.#chatHistory.push({ role: "assistant", content });
    return messageId;
  }

  async replyStream(frame: any, streamId: string, text: string, finish: boolean): Promise<string> {
    if (!this.#aiBotClient.connected) {
      throw new Error("AI Bot客户端未连接");
    }
    return this.#aiBotClient.replyStream(frame, streamId, text, finish);
  }

  getChatHistory(): AIBotChatHistory[] {
    return [...this.#chatHistory];
  }

  clearChatHistory(): void {
    this.#chatHistory = [];
  }

  getConfigInfo(): { hasAIBotCredentials: boolean; aiBotConnected: boolean } {
    return {
      hasAIBotCredentials: true,
      aiBotConnected: this.connected,
    };
  }

  get client(): AIBotClient {
    return this.#aiBotClient;
  }
}

export function createWecomAgent(config: WecomAgentConfig): WecomAgent {
  return new WecomAgent(config);
}
